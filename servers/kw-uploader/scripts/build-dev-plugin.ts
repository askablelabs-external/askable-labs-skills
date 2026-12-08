import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { zipSync } from 'fflate';

import { httpsOriginOf } from '../src/spark-origin.ts';
import { PLUGIN, REPO, ROOT, compileBinaries, packBundle, pluginVersion, writeAssets } from './bundle.ts';

const PROJECT = 'knowledge_work';
const SERVER = 'askable-labs';
const USAGE =
  'Usage: npm run build:dev-plugin -- --participant-url <https url> --spark-origin <https origin> [--out <dir>]';

const fail = (message: string): never => {
  process.stderr.write(`${message}\n${USAGE}\n`);
  process.exit(1);
};

const { values } = parseArgs({
  options: {
    'participant-url': { type: 'string' },
    'spark-origin': { type: 'string' },
    out: { type: 'string' },
  },
});

const participantUrlOf = (value: string | undefined): URL => {
  const url = value === undefined ? null : URL.canParse(value) ? new URL(value) : null;
  if (url === null || url.protocol !== 'https:') return fail('--participant-url must be an https URL.');
  url.searchParams.set('project', PROJECT);
  return url;
};

const participantUrl = participantUrlOf(values['participant-url']);
const sparkOrigin = httpsOriginOf(values['spark-origin'] ?? '') ?? fail('--spark-origin must be a bare https origin.');
const DEFAULT_OUT = join(ROOT, '.dev-plugin');
const out = resolve(values.out ?? DEFAULT_OUT);
const plugin = join(out, 'knowledge-work');
const within = (parent: string): boolean => {
  const path = relative(parent, out);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};
if (within(REPO) && !within(DEFAULT_OUT)) {
  fail(`--out must be outside the repository, or under ${DEFAULT_OUT}, so the dev host never reaches a tracked file.`);
}

type McpConfig = { mcpServers: Record<string, { type: string; url: string }> };
type PluginManifest = { displayName?: string } & Record<string, unknown>;

const rewriteJson = <T>(path: string, change: (value: T) => T): void =>
  writeFileSync(path, `${JSON.stringify(change(JSON.parse(readFileSync(path, 'utf8'))), null, 2)}\n`);

const filesUnder = (folder: string): readonly string[] =>
  readdirSync(folder).flatMap(name => {
    const path = join(folder, name);
    if (name === '.DS_Store') return [];
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });

/** One top-level `knowledge-work/` folder, the layout Cowork's plugin upload accepts. */
const zipFolder = (folder: string, output: string): void => {
  const entries = Object.fromEntries(
    filesUnder(folder).map(path => [`knowledge-work/${relative(folder, path).split('\\').join('/')}`, readFileSync(path)]),
  );
  writeFileSync(output, zipSync(entries, { level: 9 }));
};

rmSync(plugin, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(PLUGIN, plugin, { recursive: true, filter: source => !source.endsWith('.DS_Store') });

rewriteJson<McpConfig>(join(plugin, '.mcp.json'), config => {
  const server = config.mcpServers[SERVER];
  if (server === undefined) return fail(`.mcp.json has no "${SERVER}" server.`);
  return { mcpServers: { ...config.mcpServers, [SERVER]: { ...server, url: participantUrl.href } } };
});
rewriteJson<PluginManifest>(join(plugin, '.claude-plugin/plugin.json'), manifest => ({
  ...manifest,
  displayName: `${manifest.displayName ?? 'knowledge-work'} (dev)`,
}));
// The dev uploader is never released: the bundle downloads it from this folder instead.
const binDir = join(out, 'binaries');
const assets = join(out, 'release');
const binaries = await compileBinaries({ sparkOrigin, outDir: binDir });
writeAssets({ binaries, binDir, outDir: assets });
packBundle({ output: join(plugin, 'kw-uploader.mcpb'), version: pluginVersion(), url: pathToFileURL(assets).href, binaries });
zipFolder(plugin, join(out, 'knowledge-work.zip'));

process.stdout.write(
  [
    `Dev plugin: ${plugin}`,
    `Upload to Cowork (Customize, Plugins, Add, Upload plugin): ${join(out, 'knowledge-work.zip')}`,
    `Claude Code: claude --plugin-dir ${plugin}`,
    `The uploader downloads itself from ${assets}, so this copy works only on this computer.`,
    '',
  ].join('\n'),
);
