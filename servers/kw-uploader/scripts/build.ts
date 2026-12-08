import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { unzipSync } from 'fflate';

import { PRODUCTION_SPARK_ORIGIN } from '../src/spark-origin.ts';
import { BINARIES, BUNDLE, compileBinaries, packBundle, pluginVersion, releaseUrlFor } from './bundle.ts';

const contentsOf = (zip: string): ReadonlyMap<string, string> =>
  new Map(
    Object.entries(unzipSync(readFileSync(zip)))
      .filter(([name]) => !name.endsWith('/'))
      .map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')]),
  );

/**
 * Compiles the binaries into `dist/binaries` and packs a bundle that pins them. The packer stamps the
 * build time into the archive, so the check compares the files inside it: a differing release.txt
 * means the pinned binaries no longer match the source.
 */
const binaries = await compileBinaries({ sparkOrigin: PRODUCTION_SPARK_ORIGIN, outDir: BINARIES });
const version = pluginVersion();
const url = releaseUrlFor(version);

if (process.argv.includes('--check')) {
  const scratch = mkdtempSync(join(tmpdir(), 'kw-uploader-check-'));
  try {
    const fresh = join(scratch, 'kw-uploader.mcpb');
    packBundle({ output: fresh, version, url, binaries });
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
    process.stdout.write('kw-uploader.mcpb matches its source, and its pins match the binaries built from it.\n');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} else {
  packBundle({ output: BUNDLE, version, url, binaries });
  process.stdout.write(`Wrote ${BUNDLE}, pinning the binaries in ${BINARIES} for release knowledge-work-v${version}\n`);
}
