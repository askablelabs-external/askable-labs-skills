import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';

import { createServer } from '../src/server.ts';
import { TOKEN, makeHome, startFakeSpark, testConfig } from './fake-spark.ts';

import type { FakeHome, FakeSpark } from './fake-spark.ts';

describe('kw-uploader over MCP', () => {
  let home: FakeHome;
  let spark: FakeSpark;
  let client: Client;

  beforeEach(async () => {
    home = await makeHome();
    spark = await startFakeSpark();
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ config: testConfig({ origin: spark.origin, home: home.home }) }).connect(serverSide);
    client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(clientSide);
  });

  afterEach(async () => {
    await client.close();
    await spark.close();
    await home.remove();
  });

  it('lists exactly the two tools', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['find_files', 'upload_files']);
  });

  it('sends progress notifications while it uploads', async () => {
    const paths = await Promise.all(['a.xlsx', 'b.xlsx', 'c.pdf'].map(name => home.file(`Documents/${name}`)));
    const updates: { progress: number; total?: number }[] = [];

    const result = await client.callTool(
      { name: 'upload_files', arguments: { token: TOKEN, endpoint: spark.endpoint, paths } },
      CallToolResultSchema,
      { onprogress: update => updates.push(update) },
    );

    assert.equal(result.isError, false);
    assert.ok(updates.length >= 3, `expected a progress update per file, got ${updates.length}`);
    assert.equal(updates.at(-1)?.progress, updates.at(-1)?.total);
  });

  it('answers more than 20 paths with how to batch them, not a schema error', async () => {
    const result = await client.callTool({
      name: 'upload_files',
      arguments: { token: TOKEN, endpoint: spark.endpoint, paths: Array.from({ length: 21 }, (_, index) => `/tmp/${index}`) },
    });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), /agentic_coding_start_task_upload/);
    assert.equal(spark.requests.length, 0);
  });
});
