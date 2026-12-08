import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { build } from 'esbuild';
import { unzipSync } from 'fflate';

import { sparkOriginDefine } from '../src/spark-origin.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(ROOT, '../..');
export const PLUGIN = resolve(REPO, 'plugins/knowledge-work');
export const BUNDLE = join(PLUGIN, 'kw-uploader.mcpb');
export const BINARIES = join(ROOT, 'dist/binaries');
export const ASSETS = join(ROOT, 'dist/release');
const MCPB = resolve(ROOT, 'node_modules/.bin/mcpb');
const BUN = resolve(ROOT, 'node_modules/.bin/bun');
const RELEASES = 'https://github.com/askablelabs-external/askable-labs-skills/releases/download';

/**
 * Every build the launchers can ask for. The x64 builds are Bun's baseline ones, which also run on
 * processors without AVX2. The output name is part of what Bun writes, so it stays fixed.
 */
export const TARGETS = [
  { name: 'darwin-arm64', bun: 'bun-darwin-arm64', file: 'kw-uploader-darwin-arm64' },
  { name: 'darwin-x64', bun: 'bun-darwin-x64-baseline', file: 'kw-uploader-darwin-x64' },
  { name: 'linux-x64', bun: 'bun-linux-x64-baseline', file: 'kw-uploader-linux-x64' },
  { name: 'windows-x64', bun: 'bun-windows-x64-baseline', file: 'kw-uploader-windows-x64.exe' },
] as const;

export type Binary = { readonly target: string; readonly file: string; readonly sha256: string };

export type Release = { readonly version: string; readonly url: string; readonly pins: ReadonlyMap<string, string> };

export const sha256Of = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

export const pluginVersion = (): string => {
  const { version } = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')) as { version: string };
  return version;
};

/** The release the plugin version's binaries are published under, which the workflow creates. */
export const releaseUrlFor = (version: string): string => `${RELEASES}/knowledge-work-v${version}`;

/** One `key value` line each, simple enough for the shell and PowerShell launchers to read. */
export const releaseText = ({ version, url, binaries }: { version: string; url: string; binaries: readonly Binary[] }): string =>
  [`version ${version}`, `url ${url}`, ...binaries.map(binary => `${binary.target} ${binary.sha256}`), ''].join('\n');

export const parseRelease = (text: string): Release => {
  const fields = new Map(
    text
      .split('\n')
      .map(line => line.trim().split(' '))
      .filter((parts): parts is [string, string] => parts.length === 2),
  );
  const version = fields.get('version');
  const url = fields.get('url');
  if (version === undefined || url === undefined) throw new Error('release.txt has no version or url line');
  const pins = new Map(
    TARGETS.flatMap(({ name }) => {
      const pin = fields.get(name);
      return pin === undefined ? [] : [[name, pin] as const];
    }),
  );
  return { version, url, pins };
};

/** The release that a packed bundle pins. */
export const releaseOf = (bundle: string): Release => {
  const text = unzipSync(readFileSync(bundle))['server/release.txt'];
  if (text === undefined) throw new Error(`${bundle} has no server/release.txt`);
  return parseRelease(Buffer.from(text).toString('utf8'));
};

/**
 * Bundles the server with the Spark allowlist baked in as `sparkOrigin`, then compiles it with Bun
 * into a standalone executable for each target in `outDir`.
 */
export const compileBinaries = async ({ sparkOrigin, outDir }: { sparkOrigin: string; outDir: string }): Promise<readonly Binary[]> => {
  const staging = mkdtempSync(join(tmpdir(), 'kw-uploader-'));
  try {
    const entry = join(staging, 'index.cjs');
    await build({
      entryPoints: [join(ROOT, 'src/main.ts')],
      outfile: entry,
      absWorkingDir: ROOT,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      define: sparkOriginDefine(sparkOrigin),
      legalComments: 'none',
      logLevel: 'warning',
    });
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    return TARGETS.map(target => {
      const output = join(outDir, target.file);
      // A compiled uploader must never pick up a .env or bunfig.toml from the folder Claude runs in.
      execFileSync(
        BUN,
        ['build', entry, '--compile', '--minify', `--target=${target.bun}`, '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig', '--outfile', output],
        { stdio: ['ignore', 'ignore', 'inherit'] },
      );
      return { target: target.name, file: target.file, sha256: sha256Of(output) };
    });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
};

/** Gzips each binary into `outDir` under the name the launchers download. */
export const writeAssets = ({ binaries, binDir, outDir }: { binaries: readonly Binary[]; binDir: string; outDir: string }): void => {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  binaries.forEach(binary =>
    writeFileSync(join(outDir, `${binary.file}.gz`), gzipSync(readFileSync(join(binDir, binary.file)), { level: 9 })),
  );
};

/**
 * Packs the launchers, the manifest stamped with the plugin version, and a release.txt that pins
 * every binary's SHA-256 and names where to download them, as an MCP bundle at `output`.
 */
export const packBundle = ({
  output,
  version,
  url,
  binaries,
}: {
  output: string;
  version: string;
  url: string;
  binaries: readonly Binary[];
}): void => {
  const staging = mkdtempSync(join(tmpdir(), 'kw-uploader-'));
  try {
    mkdirSync(join(staging, 'server'));
    const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    writeFileSync(join(staging, 'manifest.json'), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
    copyFileSync(join(REPO, 'LICENSE'), join(staging, 'LICENSE'));
    copyFileSync(join(ROOT, 'launcher/start.sh'), join(staging, 'server/start.sh'));
    chmodSync(join(staging, 'server/start.sh'), 0o755);
    copyFileSync(join(ROOT, 'launcher/start.ps1'), join(staging, 'server/start.ps1'));
    writeFileSync(join(staging, 'server/release.txt'), releaseText({ version, url, binaries }));
    mkdirSync(dirname(output), { recursive: true });
    execFileSync(MCPB, ['pack', staging, output], { stdio: ['ignore', 'ignore', 'inherit'] });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
};
