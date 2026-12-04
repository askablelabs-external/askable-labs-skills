import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { findFiles, formatFindResults, searchFoldersOf } from './find-files.ts';
import { postJson, putFile } from './http.ts';
import { uploadFiles } from './upload.ts';

import type { UploaderConfig } from './config.ts';
import type { Progress } from './upload.ts';

export const SERVER_NAME = 'kw-uploader';
export const SERVER_VERSION = '0.1.0';

/** Bounds the input only; the real per-call limit is checked with a message that says how to batch. */
const MAX_PATHS_ACCEPTED = 1_000;

/** Byte-level progress is sent at most this often; a finished file is always reported at once. */
const PROGRESS_INTERVAL_MS = 1_000;

const text = (body: string, isError = false) => ({ content: [{ type: 'text' as const, text: body }], isError });

const UPLOAD_DESCRIPTION = [
  "Upload files from the expert's own computer to their Askable task, without the file contents passing through this conversation.",
  'First call agentic_coding_start_task_upload for the task and the kind of file (input, golden_solution or bad_sample), and pass its token and endpoint here unchanged. One token covers one call.',
  "Each path is a full path on the expert's computer, as find_files returns it. A path inside your own sandbox or workspace does not exist here.",
  `Hidden files, folders, files outside the expert's home folder, and files over 20 MB are refused. At most 20 files and 100 MB per call: for more, call again with a new token for each group. Call this as soon as you have the token, which expires about 10 minutes after it is issued.`,
  'Returns which files were stored and, for each one that was not, why.',
].join(' ');

const FIND_DESCRIPTION = [
  "Find files on the expert's computer by name, so they never have to type a path.",
  'Searches their Desktop, Documents and Downloads folders and two levels of subfolders, skipping hidden files.',
  'The query is one or more words from the file name, in any order, such as "bank statement march".',
  'Returns full paths with sizes and modified dates, newest first. Confirm the right file with the expert before uploading it.',
].join(' ');

const throttled = (send: (progress: Progress) => void) => {
  const last = { at: 0 };
  return (progress: Progress): void => {
    const now = Date.now();
    if (progress.kind === 'bytes' && now - last.at < PROGRESS_INTERVAL_MS) return;
    last.at = now;
    send(progress);
  };
};

export const createServer = ({ config }: { config: UploaderConfig }): McpServer => {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const upload = uploadFiles({ config, post: postJson, put: putFile });

  server.registerTool(
    'upload_files',
    {
      title: 'Upload files to an Askable task',
      description: UPLOAD_DESCRIPTION,
      inputSchema: {
        token: z.string().min(1).max(4096).describe('The token agentic_coding_start_task_upload returned.'),
        endpoint: z.string().min(1).max(2048).describe('The endpoint agentic_coding_start_task_upload returned.'),
        paths: z
          .array(z.string().min(1).max(4096))
          .min(1)
          .max(MAX_PATHS_ACCEPTED)
          .describe(`Full paths of the files on the expert's computer, at most ${config.limits.maxFiles}.`),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ token, endpoint, paths }, extra) => {
      const progressToken = extra._meta?.progressToken;
      const notify = throttled(({ progress, total, message }) => {
        if (progressToken === undefined) return;
        extra
          .sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total, message } })
          .catch(() => undefined);
      });
      const report = await upload({ token, endpoint, paths, signal: extra.signal, onProgress: notify });
      return text(report.lines.join('\n'), report.isError);
    },
  );

  server.registerTool(
    'find_files',
    {
      title: "Find files on the expert's computer",
      description: FIND_DESCRIPTION,
      inputSchema: {
        query: z.string().trim().min(1).max(200).describe('Words from the file name.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ query }) => {
      const folders = await searchFoldersOf({ home: config.home, platform: config.platform });
      const result = await findFiles({ folders })(query);
      return text(formatFindResults({ query, result, folders, maxFileBytes: config.limits.maxFileBytes }));
    },
  );

  return server;
};
