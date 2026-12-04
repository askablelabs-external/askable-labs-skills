import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { PRODUCTION_SPARK_ORIGIN, httpsOriginOf, sparkOriginDefine } from '../src/spark-origin.ts';

const CONFIG = fileURLToPath(new URL('../src/config.ts', import.meta.url));

/** Bundles config.ts the way the release build does and returns the allowlist it ends up with. */
const allowlistBuiltWith = async (origin: string): Promise<readonly string[]> => {
  const result = await build({
    entryPoints: [CONFIG],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    define: sparkOriginDefine(origin),
    logLevel: 'silent',
  });
  const code = result.outputFiles[0]?.text ?? '';
  const module: { SPARK_ORIGINS: readonly string[] } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
  return module.SPARK_ORIGINS;
};

describe('the build-time Spark origin', () => {
  it('pins the production origin by default', async () => {
    assert.deepEqual(await allowlistBuiltWith(PRODUCTION_SPARK_ORIGIN), [PRODUCTION_SPARK_ORIGIN]);
  });

  it('pins whatever origin the build defines, and only that one', async () => {
    assert.deepEqual(await allowlistBuiltWith('https://spark.example.test'), ['https://spark.example.test']);
  });

  for (const origin of ['http://spark.example.test', 'https://spark.example.test/api', 'https://spark.example.test?x=1', 'spark.example.test']) {
    it(`refuses to build with ${origin}`, () => {
      assert.equal(httpsOriginOf(origin), null);
      assert.throws(() => sparkOriginDefine(origin));
    });
  }
});
