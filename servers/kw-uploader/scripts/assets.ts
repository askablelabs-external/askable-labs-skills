import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { ASSETS, BINARIES, BUNDLE, TARGETS, releaseOf, sha256Of, writeAssets } from './bundle.ts';

/**
 * Gzips the binaries in `dist/binaries` into the release assets in `dist/release`, refusing any
 * binary whose SHA-256 is not the one the committed bundle pins.
 */
const { pins, version } = releaseOf(BUNDLE);
const binaries = TARGETS.map(target => {
  const path = join(BINARIES, target.file);
  if (!existsSync(path)) throw new Error(`${path} is missing. Run \`npm run build\` first.`);
  return { target: target.name, file: target.file, sha256: sha256Of(path) };
});
const unpinned = binaries.filter(binary => pins.get(binary.target) !== binary.sha256);
if (unpinned.length > 0) {
  process.stderr.write(
    `The committed bundle does not pin ${unpinned.map(binary => binary.file).join(', ')}. Run \`npm run build\` and commit the bundle.\n`,
  );
  process.exit(1);
}
writeAssets({ binaries, binDir: BINARIES, outDir: ASSETS });
process.stdout.write(`Wrote the release assets for knowledge-work-v${version} to ${ASSETS}\n`);
