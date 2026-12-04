import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { unzipSync } from 'fflate';

import { PRODUCTION_SPARK_ORIGIN } from '../src/spark-origin.ts';
import { PLUGIN, packBundle } from './bundle.ts';

const BUNDLE = join(PLUGIN, 'kw-uploader.mcpb');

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
    await packBundle({ output: fresh, sparkOrigin: PRODUCTION_SPARK_ORIGIN });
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
  await packBundle({ output: BUNDLE, sparkOrigin: PRODUCTION_SPARK_ORIGIN });
  process.stdout.write(`Wrote ${BUNDLE}\n`);
}
