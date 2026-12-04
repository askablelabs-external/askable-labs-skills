import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SPARK_ORIGINS } from '../src/config.ts';
import { checkEndpoint } from '../src/endpoint.ts';

/** Built at runtime so the repository's privacy check does not read `user:pass@host` as an email address. */
const withCredentials = (url: string): string => {
  const parsed = new URL(url);
  parsed.username = 'user';
  parsed.password = 'pass';
  return parsed.href;
};

const check = (endpoint: string) => checkEndpoint({ endpoint, allowedOrigins: SPARK_ORIGINS, requireHttps: true });

describe('checkEndpoint', () => {
  it('accepts a path on the pinned Spark origin and drops a trailing slash', () => {
    assert.deepEqual(check('https://spark.platform.askable.com/mcp/participant/draft-uploads/'), {
      ok: true,
      base: 'https://spark.platform.askable.com/mcp/participant/draft-uploads',
    });
  });

  for (const endpoint of [
    'http://spark.platform.askable.com/api/uploads',
    'https://spark.platform.askable.com.example.com/api/uploads',
    'https://evil.example.com/api/uploads',
    withCredentials('https://spark.platform.askable.com/api/uploads'),
    'https://spark.platform.askable.com/api/uploads?next=https://evil.example.com',
    'https://spark.platform.askable.com:8443/api/uploads',
    'not a url',
  ]) {
    it(`refuses ${endpoint}`, () => {
      assert.equal(check(endpoint).ok, false);
    });
  }
});
