import { mkdir, mkdtemp, realpath, rm, truncate, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { UPLOAD_LIMITS } from '../src/config.ts';

import type { UploaderConfig } from '../src/config.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const TOKEN = 'test-token-7f3a';

export type Recorded = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: Buffer;
};

export type FakeSpark = {
  readonly origin: string;
  readonly endpoint: string;
  readonly requests: Recorded[];
  close: () => Promise<void>;
};

export type Behaviour = {
  /** Answers `/request` and `/confirm`; the default signs every file and stores every confirmed one. */
  readonly api?: (path: string, body: unknown) => { status: number; body: unknown };
  /** Status for a PUT of the named file. */
  readonly putStatus?: (name: string) => number;
};

const readBody = async (request: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const send = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

type RequestBody = { files: { name: string; sizeBytes: number }[] };
type ConfirmBody = { fileIds: string[] };

export const defaultApi =
  (origin: string) =>
  (path: string, body: unknown): { status: number; body: unknown } => {
    if (path.endsWith('/request')) {
      const { files } = body as RequestBody;
      return {
        status: 200,
        body: {
          uploads: files.map(file => ({
            fileId: `id-${file.name}`,
            name: file.name,
            uploadUrl: `${origin}/store/${encodeURIComponent(file.name)}?signature=secret-signature`,
            headers: [{ name: 'Content-Type', value: 'application/octet-stream' }],
            expiresAt: '2030-01-01T00:00:00.000Z',
          })),
        },
      };
    }
    const { fileIds } = body as ConfirmBody;
    return {
      status: 200,
      body: { results: fileIds.map(fileId => ({ fileId, name: fileId.slice(3), outcome: 'stored' })) },
    };
  };

/** A loopback stand-in for Spark's upload endpoints and the signed storage links they hand out. */
export const startFakeSpark = async (behaviour: Behaviour = {}): Promise<FakeSpark> => {
  const requests: Recorded[] = [];
  const state = { origin: '' };
  const server = createServer(async (request, response) => {
    const body = await readBody(request);
    const path = new URL(request.url ?? '/', state.origin).pathname;
    requests.push({ method: request.method ?? '', path, headers: request.headers, body });
    if (request.method === 'PUT') {
      const name = decodeURIComponent(path.replace('/store/', ''));
      response.writeHead(behaviour.putStatus?.(name) ?? 200);
      response.end();
      return;
    }
    const api = behaviour.api ?? defaultApi(state.origin);
    const answer = api(path, JSON.parse(body.toString('utf8')));
    send(response, answer.status, answer.body);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  state.origin = `http://127.0.0.1:${port}`;
  return {
    origin: state.origin,
    endpoint: `${state.origin}/mcp/participant/draft-uploads`,
    requests,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
};

export type FakeHome = {
  readonly home: string;
  /** Writes a file under the home folder and returns its absolute path. */
  file: (relativePath: string, contents?: string | Buffer) => Promise<string>;
  /** A file of the given size without writing its bytes. */
  sparse: (relativePath: string, sizeBytes: number) => Promise<string>;
  remove: () => Promise<void>;
};

export const makeHome = async (): Promise<FakeHome> => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'kw-home-')));
  const file = async (relativePath: string, contents: string | Buffer = `contents of ${relativePath}`) => {
    const path = join(home, relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
    return path;
  };
  const sparse = async (relativePath: string, sizeBytes: number) => {
    const path = await file(relativePath, '');
    await truncate(path, sizeBytes);
    return path;
  };
  return { home, file, sparse, remove: () => rm(home, { recursive: true, force: true }) };
};

export const testConfig = ({ origin, home }: { origin: string; home: string }): UploaderConfig => ({
  allowedOrigins: [origin],
  requireHttps: false,
  limits: UPLOAD_LIMITS,
  home,
  platform: process.platform,
});
