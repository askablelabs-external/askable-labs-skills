import { z } from 'zod';

import { checkEndpoint, parseUrl } from './endpoint.ts';
import { postJson, putFile } from './http.ts';
import { checkLocalFile, formatSize } from './local-files.ts';

import type { UploaderConfig } from './config.ts';
import type { ApiOutcome, Header, Outcome } from './http.ts';
import type { FileProblem, LocalFile } from './local-files.ts';

const requestResponse = z.object({
  uploads: z.array(
    z.object({
      fileId: z.string().min(1),
      name: z.string(),
      uploadUrl: z.string().min(1),
      headers: z.array(z.object({ name: z.string(), value: z.string() })),
      expiresAt: z.string().optional(),
    }),
  ),
});

const confirmResponse = z.object({
  results: z.array(z.object({ fileId: z.string(), name: z.string().nullable(), outcome: z.string() })),
});

/** Spark's reason for each confirm outcome other than `stored`, in words for the expert. */
const OUTCOME_REASONS: Readonly<Record<string, string>> = {
  not_found: 'Askable has no record of this upload',
  removed: 'the file was removed from the task before it was confirmed',
  not_uploaded: 'the file did not arrive in storage',
  over_limit: "the task's file limits would be exceeded",
};

const reasonFor = (outcome: string | undefined): string | null => {
  if (outcome === 'stored') return null;
  if (outcome === undefined) return 'Askable did not confirm this file';
  return OUTCOME_REASONS[outcome] ?? `Askable did not keep it (${outcome})`;
};

const NEW_TOKEN =
  'The upload token was already used, has expired, or is not recognised. Get a new one with agentic_coding_start_task_upload for the same task and kind, then call upload_files again straight away.';

/** Spark refuses a file list it cannot accept, such as a bad name, with 422 and leaves the token unused. */
const TOKEN_KEPT = 'The same token still works: fix what Askable named and call upload_files again with it.';

export type FileResult = { readonly name: string; readonly sizeBytes: number; readonly failure: string | null };

export type UploadReport = { readonly stored: number; readonly lines: readonly string[]; readonly isError: boolean };

/** `bytes` fires for every chunk read, `step` when a file finishes: callers throttle the first. */
export type Progress = {
  readonly kind: 'bytes' | 'step';
  readonly progress: number;
  readonly total: number;
  readonly message: string;
};

export type UploadDeps = {
  readonly config: UploaderConfig;
  readonly post: typeof postJson;
  readonly put: typeof putFile;
};

const failed = (message: string): UploadReport => ({ stored: 0, lines: [message], isError: true });

const apiFailure = ({ outcome, step }: { outcome: Extract<ApiOutcome, { ok: false }>; step: 'request' | 'confirm' }): string => {
  if (outcome.status === 401) return NEW_TOKEN;
  const failure = `Askable could not ${step === 'request' ? 'prepare' : 'confirm'} the upload: ${outcome.message}`;
  return step === 'request' && outcome.status === 422 ? `${failure} ${TOKEN_KEPT}` : failure;
};

const duplicateNames = (files: readonly LocalFile[]): ReadonlySet<string> => {
  const counts = files.reduce((seen, file) => seen.set(file.name, (seen.get(file.name) ?? 0) + 1), new Map<string, number>());
  return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name));
};

const mapWithConcurrency = async <T, R>({
  items,
  limit,
  run,
}: {
  items: readonly T[];
  limit: number;
  run: (item: T) => Promise<R>;
}): Promise<readonly R[]> => {
  const results: R[] = new Array<R>(items.length);
  const queue = items.map((item, index) => ({ item, index }));
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      results[next.index] = await run(next.item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

const summaryOf = ({
  results,
  refused,
}: {
  results: readonly FileResult[];
  refused: readonly FileProblem[];
}): UploadReport => {
  const stored = results.filter(result => result.failure === null);
  const notStored = [
    ...results.flatMap(result => (result.failure === null ? [] : [`- ${result.name}: ${result.failure}`])),
    ...refused.map(problem => `- ${problem.name}: ${problem.reason}`),
  ];
  const total = results.length + refused.length;
  const lines = [
    `Stored ${stored.length} of ${total} file${total === 1 ? '' : 's'}.`,
    ...stored.map(result => `- ${result.name} (${formatSize(result.sizeBytes)})`),
    ...(notStored.length === 0 ? [] : ['Not stored:', ...notStored]),
    'Call agentic_coding_get_task_draft to see every file the task now has.',
  ];
  return { stored: stored.length, lines, isError: stored.length === 0 };
};

/**
 * Uploads files from the expert's disk to their task: checks every path locally, asks Spark for
 * signed links with the token, streams each file to its link, then asks Spark to confirm. The
 * report names files only: never a link, the token or file contents.
 */
export const uploadFiles =
  ({ config, post, put }: UploadDeps) =>
  async ({
    token,
    endpoint,
    paths,
    signal,
    onProgress,
  }: {
    token: string;
    endpoint: string;
    paths: readonly string[];
    signal: AbortSignal | undefined;
    onProgress: (progress: Progress) => void;
  }): Promise<UploadReport> => {
    const { limits } = config;
    const target = checkEndpoint({ endpoint, allowedOrigins: config.allowedOrigins, requireHttps: config.requireHttps });
    if (!target.ok) return failed(target.reason);
    if (paths.length === 0) return failed('No files were given.');
    if (paths.length > limits.maxFiles) {
      return failed(
        `At most ${limits.maxFiles} files go in one call, and this call had ${paths.length}. Nothing was sent. Upload the first ${limits.maxFiles} with this token, then get a new token with agentic_coding_start_task_upload for each further group of up to ${limits.maxFiles}.`,
      );
    }

    const checks = await Promise.all(paths.map(checkLocalFile({ home: config.home, maxFileBytes: limits.maxFileBytes })));
    const checked = checks.flatMap(check => (check.ok ? [check.file] : []));
    const duplicates = duplicateNames(checked);
    const refused = [
      ...checks.flatMap(check => (check.ok ? [] : [check.problem])),
      ...checked
        .filter(file => duplicates.has(file.name))
        .map(file => ({ path: file.path, name: file.path, reason: 'another file in this call has the same name; rename one' })),
    ];
    const accepted = checked.filter(file => !duplicates.has(file.name));
    if (accepted.length === 0) return { ...summaryOf({ results: [], refused }), isError: true };

    const totalBytes = accepted.reduce((sum, file) => sum + file.sizeBytes, 0);
    if (totalBytes > limits.maxTotalBytes) {
      return failed(
        `These files come to ${formatSize(totalBytes)}, and one call takes at most ${formatSize(limits.maxTotalBytes)}. Nothing was sent. Upload them in smaller groups, each with its own token.`,
      );
    }

    const requested = await post({
      url: `${target.base}/request`,
      token,
      body: { files: accepted.map(file => ({ name: file.name, sizeBytes: file.sizeBytes })) },
      signal,
    });
    if (!requested.ok) return failed(apiFailure({ outcome: requested, step: 'request' }));
    const parsedRequest = requestResponse.safeParse(requested.body);
    if (!parsedRequest.success) return failed('Askable sent an answer the uploader could not read. Nothing was uploaded.');
    const uploadsByName = new Map(parsedRequest.data.uploads.map(upload => [upload.name, upload]));

    const progress = { done: 0 };
    const report = (kind: Progress['kind'], message: string) =>
      onProgress({ kind, progress: progress.done, total: totalBytes, message });

    const sendOne = async (file: LocalFile): Promise<FileResult & { fileId: string | null }> => {
      const upload = uploadsByName.get(file.name);
      if (upload === undefined) {
        return { name: file.name, sizeBytes: file.sizeBytes, fileId: null, failure: 'Askable did not accept this file' };
      }
      const link = parseUrl(upload.uploadUrl);
      const linkAllowed = link !== null && (link.protocol === 'https:' || (!config.requireHttps && link.protocol === 'http:'));
      const sent: Outcome<null> = linkAllowed
        ? await put({
            url: upload.uploadUrl,
            headers: upload.headers satisfies readonly Header[],
            path: file.path,
            sizeBytes: file.sizeBytes,
            signal,
            onBytes: bytes => {
              progress.done += bytes;
              report('bytes', `Uploading ${file.name}`);
            },
          })
        : { ok: false, message: 'Askable gave an upload link the uploader does not trust' };
      report('step', sent.ok ? `Sent ${file.name}` : `Could not send ${file.name}`);
      return sent.ok
        ? { name: file.name, sizeBytes: file.sizeBytes, fileId: upload.fileId, failure: null }
        : { name: file.name, sizeBytes: file.sizeBytes, fileId: null, failure: sent.message };
    };

    report('step', `Uploading ${accepted.length} file${accepted.length === 1 ? '' : 's'}`);
    const sent = await mapWithConcurrency({ items: accepted, limit: limits.concurrency, run: sendOne });
    const fileIds = sent.flatMap(result => (result.fileId === null ? [] : [result.fileId]));
    if (fileIds.length === 0) return { ...summaryOf({ results: sent, refused }), isError: true };

    const confirmed = await post({ url: `${target.base}/confirm`, token, body: { fileIds }, signal });
    if (!confirmed.ok) {
      return failed(
        `${apiFailure({ outcome: confirmed, step: 'confirm' })} The files were sent but not confirmed, so they may not be on the task; check with agentic_coding_get_task_draft.`,
      );
    }
    const parsedConfirm = confirmResponse.safeParse(confirmed.body);
    if (!parsedConfirm.success) {
      return failed('Askable sent an answer the uploader could not read. Check the files with agentic_coding_get_task_draft.');
    }
    const outcomes = new Map(parsedConfirm.data.results.map(result => [result.fileId, result.outcome]));
    const results = sent.map(result =>
      result.fileId === null ? result : { ...result, failure: reasonFor(outcomes.get(result.fileId)) },
    );
    return summaryOf({ results, refused });
  };
