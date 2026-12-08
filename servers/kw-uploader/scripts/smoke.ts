import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { getMcpConfigForManifest, unpackExtension } from '@anthropic-ai/mcpb';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { ASSETS, BUNDLE } from './bundle.ts';

import type { McpbManifestAny } from '@anthropic-ai/mcpb';

/**
 * Starts the uploader the way a host does: unpacks the bundle, resolves its command for this
 * platform from the manifest, and runs it on a PATH with no Node.js. The bundle's release.txt is
 * pointed at local assets, keeping its pins, so the launcher downloads, verifies and caches the
 * real binary. Two cold starts race for the download, then a warm start runs from the cache. Each
 * start lists the tools and finds a file in a stand-in home folder.
 */
const { values } = parseArgs({ options: { bundle: { type: 'string' }, assets: { type: 'string' } } });
const bundle = resolve(values.bundle ?? BUNDLE);
const assets = resolve(values.assets ?? ASSETS);
const scratch = mkdtempSync(join(tmpdir(), 'kw-uploader-smoke-'));

const systemPath = (): string => {
  if (process.platform !== 'win32') return ['/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(delimiter);
  const windows = process.env.SystemRoot ?? 'C:\\Windows';
  return [`${windows}\\System32`, windows, `${windows}\\System32\\WindowsPowerShell\\v1.0`].join(delimiter);
};

type Start = { readonly label: string; readonly seconds: number; readonly tools: readonly string[]; readonly stderr: string };

try {
  const extension = join(scratch, 'extension');
  assert.ok(await unpackExtension({ mcpbPath: bundle, outputDir: extension, silent: true }), 'could not unpack the bundle');
  const releasePath = join(extension, 'server/release.txt');
  const localUrl = pathToFileURL(assets).href;
  writeFileSync(releasePath, readFileSync(releasePath, 'utf8').replace(/^url .*$/m, `url ${localUrl}`));

  const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8')) as McpbManifestAny;
  const config = await getMcpConfigForManifest({ manifest, extensionPath: extension, systemDirs: {}, userConfig: {}, pathSeparator: sep });
  assert.ok(config !== undefined, 'the manifest gave no MCP config');

  const path = systemPath();
  const node = process.platform === 'win32' ? 'node.exe' : 'node';
  assert.ok(!path.split(delimiter).some(dir => existsSync(join(dir, node))), `${node} is on the smoke-test PATH`);
  const home = join(scratch, 'home');
  mkdirSync(join(home, 'Documents'), { recursive: true });
  writeFileSync(join(home, 'Documents', 'smoke ledger.xlsx'), 'ledger');
  const env = { PATH: path, HOME: home, USERPROFILE: home, KW_UPLOADER_CACHE: join(scratch, 'cache') };

  const start = async (label: string): Promise<Start> => {
    const began = performance.now();
    const transport = new StdioClientTransport({ command: config.command, args: config.args ?? [], env, stderr: 'pipe' });
    const stderr: string[] = [];
    transport.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk.toString('utf8')));
    const client = new Client({ name: 'kw-uploader-smoke', version: '0.0.0' });
    try {
      await client.connect(transport, { timeout: 120_000 });
      const { tools } = await client.listTools();
      const found = await client.callTool({ name: 'find_files', arguments: { query: 'smoke ledger' } });
      assert.match(JSON.stringify(found.content), /smoke ledger\.xlsx/, `${label}: find_files did not find the file`);
      return { label, seconds: (performance.now() - began) / 1000, tools: tools.map(tool => tool.name).sort(), stderr: stderr.join('') };
    } catch (error) {
      throw new Error(`${label} failed: ${error instanceof Error ? error.message : String(error)}\n${stderr.join('')}`);
    } finally {
      await client.close();
    }
  };

  const starts = [...(await Promise.all([start('cold start A'), start('cold start B')])), await start('warm start')];
  starts.forEach(({ label, seconds, tools, stderr }) => {
    process.stdout.write(`${label}: ${seconds.toFixed(2)} s, tools ${tools.join(', ')}\n${stderr.replace(/^/gm, '  ')}\n`);
    assert.deepEqual(tools, ['find_files', 'upload_files']);
  });
  process.stdout.write(`${config.command} ${(config.args ?? []).join(' ')} answered with no Node.js on PATH.\n`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
