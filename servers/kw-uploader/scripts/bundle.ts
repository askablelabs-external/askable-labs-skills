import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { sparkOriginDefine } from '../src/spark-origin.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(ROOT, '../..');
export const PLUGIN = resolve(REPO, 'plugins/knowledge-work');
const MCPB = resolve(ROOT, 'node_modules/.bin/mcpb');

/**
 * Bundles the server into one file beside its manifest, with the Spark allowlist baked in as
 * `sparkOrigin`, then packs that folder as an MCP bundle at `output`.
 */
export const packBundle = async ({ output, sparkOrigin }: { output: string; sparkOrigin: string }): Promise<void> => {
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
      define: sparkOriginDefine(sparkOrigin),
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
