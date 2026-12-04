import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { postJson, putFile } from '../src/http.ts';
import { uploadFiles } from '../src/upload.ts';
import { TOKEN, defaultApi, makeHome, startFakeSpark, testConfig } from './fake-spark.ts';

import type { Progress } from '../src/upload.ts';
import type { Behaviour, FakeHome, FakeSpark } from './fake-spark.ts';

const MEBIBYTE = 1024 * 1024;

describe('upload_files', () => {
  let home: FakeHome;
  let spark: FakeSpark;

  const start = async (behaviour: Behaviour = {}) => {
    spark = await startFakeSpark(behaviour);
    return uploadFiles({ config: testConfig({ origin: spark.origin, home: home.home }), post: postJson, put: putFile });
  };

  const run = async ({
    paths,
    behaviour,
    endpoint,
    onProgress = () => undefined,
  }: {
    paths: readonly string[];
    behaviour?: Behaviour;
    endpoint?: string;
    onProgress?: (progress: Progress) => void;
  }) => {
    const upload = await start(behaviour);
    const report = await upload({ token: TOKEN, endpoint: endpoint ?? spark.endpoint, paths, signal: undefined, onProgress });
    return { report, text: report.lines.join('\n') };
  };

  const calls = (method: string) => spark.requests.filter(request => request.method === method);

  beforeEach(async () => {
    home = await makeHome();
  });

  afterEach(async () => {
    await spark?.close();
    await home.remove();
  });

  it('requests links, streams each file with the signed headers, confirms, and reports by name only', async () => {
    const ledger = await home.file('Documents/General ledger.xlsx', Buffer.alloc(300_000, 7));
    const statement = await home.file('Downloads/statement.pdf', 'pdf bytes');
    const progress: Progress[] = [];

    const { report, text } = await run({ paths: [ledger, statement], onProgress: update => progress.push(update) });

    const [request, confirm] = calls('POST');
    assert.equal(request?.path, '/mcp/participant/draft-uploads/request');
    assert.equal(request?.headers.authorization, `Bearer ${TOKEN}`);
    assert.deepEqual(JSON.parse(request?.body.toString() ?? ''), {
      files: [
        { name: 'General ledger.xlsx', sizeBytes: 300_000 },
        { name: 'statement.pdf', sizeBytes: 9 },
      ],
    });
    const puts = calls('PUT');
    assert.equal(puts.length, 2);
    const ledgerPut = puts.find(put => put.path.endsWith(encodeURIComponent('General ledger.xlsx')));
    assert.deepEqual(ledgerPut?.body, Buffer.alloc(300_000, 7));
    assert.equal(ledgerPut?.headers['content-type'], 'application/octet-stream');
    assert.equal(ledgerPut?.headers['content-length'], '300000');
    assert.equal(ledgerPut?.headers.authorization, undefined);
    assert.equal(confirm?.path, '/mcp/participant/draft-uploads/confirm');
    assert.deepEqual(JSON.parse(confirm?.body.toString() ?? '').fileIds.sort(), ['id-General ledger.xlsx', 'id-statement.pdf']);

    assert.equal(report.stored, 2);
    assert.equal(report.isError, false);
    assert.match(text, /Stored 2 of 2 files/);
    assert.doesNotMatch(text, new RegExp(`${TOKEN}|signature|127\\.0\\.0\\.1|/store/`));
    assert.equal(progress.at(-1)?.progress, 300_009);
    assert.ok(progress.every(update => update.total === 300_009));
  });

  it('refuses an endpoint outside the allowlist without sending anything', async () => {
    const file = await home.file('Desktop/a.csv');
    const { report, text } = await run({ paths: [file], endpoint: 'https://uploads.example.com/api/uploads' });
    assert.equal(report.isError, true);
    assert.match(text, /not an Askable address/);
    assert.equal(spark.requests.length, 0);
  });

  it('tells the agent to get a new token when Spark answers 401', async () => {
    const file = await home.file('Desktop/a.csv');
    const { report, text } = await run({
      paths: [file],
      behaviour: { api: () => ({ status: 401, body: { error: { code: 'invalid_token' } } }) },
    });
    assert.equal(report.isError, true);
    assert.match(text, /agentic_coding_start_task_upload/);
    assert.equal(calls('PUT').length, 0);
  });

  it("passes on Spark's reason for refusing the file list and says the token still works", async () => {
    const file = await home.file('Desktop/a.csv');
    const { text } = await run({
      paths: [file],
      behaviour: {
        api: () => ({ status: 422, body: { error: { code: 'invalid_name', message: 'a.csv is not an allowed name.' } } }),
      },
    });
    assert.match(text, /a\.csv is not an allowed name\. The same token still works/);
    assert.equal(calls('PUT').length, 0);
  });

  it('refuses more than 20 files before contacting Spark and says how to batch them', async () => {
    const paths = await Promise.all(Array.from({ length: 21 }, (_, index) => home.file(`Documents/input ${index}.csv`)));
    const { report, text } = await run({ paths });
    assert.equal(report.isError, true);
    assert.match(text, /At most 20 files go in one call, and this call had 21\. Nothing was sent\./);
    assert.match(text, /new token with agentic_coding_start_task_upload/);
    assert.equal(spark.requests.length, 0);
  });

  it('refuses hidden, missing, oversized, outside-home and duplicate files while sending the rest', async () => {
    const good = await home.file('Documents/trial balance.xlsx');
    const hidden = await home.file('Documents/.env', 'SECRET=1');
    const big = await home.sparse('Downloads/huge.xlsx', 21 * MEBIBYTE);
    const outside = await mkdtemp(join(tmpdir(), 'kw-outside-'));
    await writeFile(join(outside, 'passwords.txt'), 'secret');
    const first = await home.file('Desktop/copy/report.pdf');
    const link = join(home.home, 'Desktop', 'notes.txt');
    await symlink(join(outside, 'passwords.txt'), link);
    const second = await home.file('Downloads/report.pdf');

    const { report, text } = await run({
      paths: [good, hidden, big, link, join(home.home, 'Desktop/missing.pdf'), first, second, join(home.home, 'Desktop'), 'Documents/relative.pdf'],
    });
    await rm(outside, { recursive: true, force: true });

    assert.equal(report.stored, 1);
    assert.match(text, /Stored 1 of 9 files/);
    assert.match(text, /\.env: hidden files/);
    assert.match(text, /huge\.xlsx: it is 21\.0 MB and the limit is 20\.0 MB/);
    assert.match(text, /notes\.txt: it is outside your home folder/);
    assert.match(text, /missing\.pdf: there is no file/);
    assert.match(text, /copy\/report\.pdf: another file in this call has the same name/);
    assert.match(text, /it is a folder/);
    assert.match(text, /relative\.pdf: it is not a full path/);
    const [request] = calls('POST');
    assert.deepEqual(JSON.parse(request?.body.toString() ?? '').files.map((file: { name: string }) => file.name), [
      'trial balance.xlsx',
    ]);
    assert.ok(calls('PUT').every(put => !put.body.toString().includes('secret')));
  });

  it('refuses a call over the total size cap before contacting Spark', async () => {
    const paths = await Promise.all(
      Array.from({ length: 6 }, (_, index) => home.sparse(`Documents/part ${index}.xlsx`, 18 * MEBIBYTE)),
    );
    const { report, text } = await run({ paths });
    assert.equal(report.isError, true);
    assert.match(text, /at most 100\.0 MB/);
    assert.equal(spark.requests.length, 0);
  });

  it('reports a file the store refused and confirms only the files that arrived', async () => {
    const good = await home.file('Documents/inputs.xlsx');
    const refused = await home.file('Documents/rejected.xlsx');
    const { report, text } = await run({
      paths: [good, refused],
      behaviour: { putStatus: name => (name === 'rejected.xlsx' ? 403 : 200) },
    });
    assert.equal(report.stored, 1);
    assert.match(text, /rejected\.xlsx: the file store refused it \(HTTP 403\)/);
    const confirm = calls('POST')[1];
    assert.deepEqual(JSON.parse(confirm?.body.toString() ?? '').fileIds, ['id-inputs.xlsx']);
  });

  it("reports Spark's reason for a file it did not keep at confirm", async () => {
    const file = await home.file('Documents/answer.xlsx');
    const { report, text } = await run({
      paths: [file],
      behaviour: {
        api: (path, body) =>
          path.endsWith('/confirm')
            ? { status: 200, body: { results: [{ fileId: 'id-answer.xlsx', name: null, outcome: 'over_limit' }] } }
            : defaultApi(spark.origin)(path, body),
      },
    });
    assert.equal(report.isError, true);
    assert.match(text, /answer\.xlsx: the task's file limits would be exceeded/);
  });
});
