import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { findFiles, formatFindResults, nameMatches, searchFoldersOf } from '../src/find-files.ts';
import { makeHome } from './fake-spark.ts';

import type { FakeHome } from './fake-spark.ts';

describe('find_files', () => {
  let home: FakeHome;

  const find = async (query: string) => {
    const folders = await searchFoldersOf({ home: home.home, platform: 'darwin' });
    const result = await findFiles({ folders })(query);
    return { folders, result };
  };

  beforeEach(async () => {
    home = await makeHome();
  });

  afterEach(async () => {
    await home.remove();
  });

  it('matches every word of the query in any order and case', () => {
    assert.equal(nameMatches({ fileName: 'Bank_Statement-March 2026.pdf', query: 'march bank statement' }), true);
    assert.equal(nameMatches({ fileName: 'Bank statement April.pdf', query: 'march bank' }), false);
    assert.equal(nameMatches({ fileName: 'anything.pdf', query: '  ' }), false);
  });

  it('finds files in Desktop, Documents and Downloads up to two subfolders deep', async () => {
    const shallow = await home.file('Downloads/bank statement.pdf');
    const deep = await home.file('Documents/Clients/Acme/bank statement 2.pdf');
    await home.file('Documents/a/b/c/bank statement too deep.pdf');
    await home.file('Music/bank statement elsewhere.pdf');

    const { result } = await find('bank statement');

    assert.deepEqual(result.matches.map(match => match.path).sort(), [deep, shallow].sort());
    assert.equal(result.matches.find(match => match.path === shallow)?.sizeBytes, 'contents of Downloads/bank statement.pdf'.length);
  });

  it('skips hidden files and hidden folders', async () => {
    await home.file('Desktop/.ledger.xlsx');
    await home.file('Desktop/.cache/ledger.xlsx');
    const visible = await home.file('Desktop/ledger.xlsx');

    const { result } = await find('ledger');

    assert.deepEqual(result.matches.map(match => match.path), [visible]);
  });

  it('caps the results and says how many matched', async () => {
    await Promise.all(Array.from({ length: 25 }, (_, index) => home.file(`Documents/invoice ${index}.pdf`)));

    const { folders, result } = await find('invoice');

    assert.equal(result.matches.length, 20);
    assert.equal(result.total, 25);
    const text = formatFindResults({ query: 'invoice', result, folders, maxFileBytes: 20 * 1024 * 1024 });
    assert.match(text, /^25 files named like "invoice" in Documents/);
    assert.match(text, /the 20 newest shown/);
  });

  it('marks a file too large to upload', async () => {
    await home.sparse('Desktop/big model.xlsx', 25 * 1024 * 1024);
    const { folders, result } = await find('model');
    const text = formatFindResults({ query: 'model', result, folders, maxFileBytes: 20 * 1024 * 1024 });
    assert.match(text, /25\.0 MB, modified \d{4}-\d{2}-\d{2}, too large to upload/);
  });
});
