import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { unzipSync } from 'fflate';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(ROOT, '../..');
const BUNDLE = resolve(REPO, 'plugins/knowledge-work/kw-uploader.mcpb');
const MCPB = resolve(ROOT, 'node_modules/.bin/mcpb');

/** Bundles the server into one file beside its manifest, then packs that folder as an MCP bundle. */
const pack = async (output: string): Promise<void> => {
  const staging = mkdtempSync(join(tmpdir(), 'kw-uploader-'));
  try {
    await build({
      entryPoints: [join(ROOT, 'src/main.ts')],
      outfile: join(staging, 'server/index.cjs'),
      absWorkingDir: ROOT,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      legalComments: 'none',
      logLevel: 'warning',
    });
    copyFileSync(join(ROOT, 'manifest.json'), join(staging, 'manifest.json'));
    copyFileSync(join(REPO, 'LICENSE'), join(staging, 'LICENSE'));
    mkdirSync(dirname(output), { recursive: true });
    execFileSync(MCPB, ['pack', staging, output], { stdio: ['ignore', 'ignore', 'inherit'] });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
};

const contentsOf = (zip: string): ReadonlyMap<string, string> =>
  new Map(
    Object.entries(unzipSync(readFileSync(zip)))
      .filter(([name]) => !name.endsWith('/'))
      .map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')]),
  );

/** The packer stamps the build time into the archive, so the check compares the files inside it. */
const check = async (): Promise<void> => {
  const scratch = mkdtempSync(join(tmpdir(), 'kw-uploader-check-'));
  try {
    const fresh = join(scratch, 'kw-uploader.mcpb');
    await pack(fresh);
    const built = contentsOf(fresh);
    const committed = contentsOf(BUNDLE);
    const differing = [...new Set([...built.keys(), ...committed.keys()])].filter(
      name => built.get(name) !== committed.get(name),
    );
    if (differing.length > 0) {
      process.stderr.write(
        `plugins/knowledge-work/kw-uploader.mcpb is out of date (${differing.join(', ')}). Run \`npm run build\` in servers/kw-uploader and commit it.\n`,
      );
      process.exit(1);
    }
    process.stdout.write('kw-uploader.mcpb matches its source.\n');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

if (process.argv.includes('--check')) await check();
else {
  await pack(BUNDLE);
  process.stdout.write(`Wrote ${BUNDLE}\n`);
}
