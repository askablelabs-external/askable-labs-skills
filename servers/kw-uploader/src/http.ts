import { createReadStream } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export type ApiOutcome =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly unauthorized: boolean; readonly message: string };

const REQUEST_TIMEOUT_MS = 60_000;
/** A PUT that sends nothing for this long has stalled; a slow but moving upload is never cut off. */
const UPLOAD_IDLE_TIMEOUT_MS = 120_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Spark reports failures as `{ error: { code, message } }`; only that message is passed on. */
export const apiErrorOf = (body: unknown): { code: string; message: string } | undefined => {
  if (!isRecord(body) || !isRecord(body.error)) return undefined;
  const { code, message } = body.error;
  return typeof message === 'string' ? { code: typeof code === 'string' ? code : 'error', message } : undefined;
};

const timeoutSignal = ({ signal, timeoutMs }: { signal: AbortSignal | undefined; timeoutMs: number }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timed out')), timeoutMs);
  const forward = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', forward, { once: true });
  const dispose = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forward);
  };
  return { signal: controller.signal, dispose };
};

/**
 * POSTs JSON to Spark with the upload token. Redirects are refused so the token is never forwarded
 * to another host.
 */
export const postJson = async ({
  url,
  token,
  body,
  signal,
}: {
  url: string;
  token: string;
  body: unknown;
  signal: AbortSignal | undefined;
}): Promise<ApiOutcome> => {
  const timed = timeoutSignal({ signal, timeoutMs: REQUEST_TIMEOUT_MS });
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: timed.signal,
    });
    const parsed: unknown = await response.json().catch(() => undefined);
    const unauthorized = response.status === 401;
    const apiError = apiErrorOf(parsed);
    if (apiError !== undefined) return { ok: false, unauthorized, message: apiError.message };
    if (!response.ok) {
      return { ok: false, unauthorized, message: `Askable answered with an error (HTTP ${response.status})` };
    }
    if (parsed === undefined) {
      return { ok: false, unauthorized: false, message: 'Askable sent an answer the uploader could not read' };
    }
    return { ok: true, body: parsed };
  } catch (error: unknown) {
    const timedOut = timed.signal.reason instanceof Error && timed.signal.reason.message === 'timed out';
    return {
      ok: false,
      unauthorized: false,
      message: timedOut ? 'Askable did not answer in time' : 'could not reach Askable; check the internet connection',
    };
  } finally {
    timed.dispose();
  }
};

export type Header = { readonly name: string; readonly value: string };

/**
 * Streams one file to its signed storage link with exactly the headers Spark signed, plus its
 * length: a signed link refuses a chunked upload. `onBytes` reports each chunk as it is read.
 */
export const putFile = ({
  url,
  headers,
  path,
  sizeBytes,
  signal,
  onBytes,
}: {
  url: string;
  headers: readonly Header[];
  path: string;
  sizeBytes: number;
  signal: AbortSignal | undefined;
  onBytes: (bytes: number) => void;
}): Promise<Outcome<null>> =>
  new Promise(resolve => {
    const target = new URL(url);
    const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const signedHeaders = Object.fromEntries(headers.map(header => [header.name, header.value]));
    const hasLength = headers.some(header => header.name.toLowerCase() === 'content-length');
    const request = send(target, {
      method: 'PUT',
      headers: hasLength ? signedHeaders : { ...signedHeaders, 'content-length': String(sizeBytes) },
      signal,
    });
    request.setTimeout(UPLOAD_IDLE_TIMEOUT_MS, () => request.destroy(new Error('timed out')));
    request.on('response', response => {
      response.resume();
      response.on('end', () => {
        const status = response.statusCode ?? 0;
        resolve(
          status >= 200 && status < 300
            ? { ok: true, value: null }
            : { ok: false, message: `the file store refused it (HTTP ${status})` },
        );
      });
    });
    request.on('error', error => {
      resolve({
        ok: false,
        message:
          error.message === 'timed out' ? 'the upload stalled and was stopped' : 'the connection dropped during the upload',
      });
    });
    const file = createReadStream(path);
    file.on('data', chunk => onBytes(chunk.length));
    file.on('error', () => {
      request.destroy(new Error('read failed'));
      resolve({ ok: false, message: 'the file could not be read during the upload' });
    });
    file.pipe(request);
  });
