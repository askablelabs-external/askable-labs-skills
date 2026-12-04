import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { formatSize } from './local-files.ts';

import type { Dirent } from 'node:fs';

export type FoundFile = {
  readonly path: string;
  readonly sizeBytes: number;
  readonly modified: Date;
};

export type SearchFolder = { readonly label: string; readonly path: string };

const USER_FOLDERS = ['Desktop', 'Documents', 'Downloads'] as const;
/** Subfolder levels searched below each folder, so `Downloads/Client/October/statement.pdf` is found. */
const SUBFOLDER_DEPTH = 2;
const MAX_ENTRIES_SCANNED = 20_000;
/** A folder this full is an export, a photo library or a code checkout, not where task files live. */
const MAX_ENTRIES_PER_SUBFOLDER = 2_000;
const MAX_RESULTS = 20;
/** App bundles and libraries are folders on macOS but read as single items to the expert. */
const SKIPPED_FOLDER = /^(node_modules|\$RECYCLE\.BIN)$|\.(app|photoslibrary|musiclibrary|tvlibrary|bundle|framework)$/i;

const listEntries = async (path: string): Promise<readonly Dirent[]> =>
  readdir(path, { withFileTypes: true }).catch((): Dirent[] => []);

const isDirectory = async (path: string): Promise<boolean> =>
  stat(path)
    .then(stats => stats.isDirectory())
    .catch(() => false);

/**
 * The expert's Desktop, Documents and Downloads. On Windows these are often moved into OneDrive, so
 * `OneDrive…/Desktop` and `OneDrive…/Documents` count as the same folders.
 */
export const searchFoldersOf = async ({
  home,
  platform,
}: {
  home: string;
  platform: NodeJS.Platform;
}): Promise<readonly SearchFolder[]> => {
  const oneDriveRoots =
    platform === 'win32'
      ? (await listEntries(home))
          .filter(entry => entry.isDirectory() && entry.name.startsWith('OneDrive'))
          .map(entry => join(home, entry.name))
      : [];
  const candidates = [home, ...oneDriveRoots].flatMap(root =>
    USER_FOLDERS.map(label => ({ label, path: join(root, label) })),
  );
  const present = await Promise.all(candidates.map(async folder => ((await isDirectory(folder.path)) ? [folder] : [])));
  return present.flat();
};

const wordsOf = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .split(/[\s_\-.()[\],]+/)
    .filter(word => word !== '');

/** Every word of the query appears somewhere in the file name, in any order and case. */
export const nameMatches = ({ fileName, query }: { fileName: string; query: string }): boolean => {
  const name = fileName.toLowerCase();
  const words = wordsOf(query);
  return words.length > 0 && words.every(word => name.includes(word));
};

/** Breadth first, so files near the top of a folder are found before the scan budget runs out. */
const matchingFiles = async ({ roots, query }: { roots: readonly string[]; query: string }): Promise<readonly string[]> => {
  const found: string[] = [];
  const queue = roots.map(path => ({ path, depth: 0 }));
  const budget = { scanned: 0 };
  for (let folder = queue.shift(); folder !== undefined && budget.scanned < MAX_ENTRIES_SCANNED; folder = queue.shift()) {
    const entries = await listEntries(folder.path);
    budget.scanned += entries.length;
    if (folder.depth > 0 && entries.length > MAX_ENTRIES_PER_SUBFOLDER) continue;
    const visible = entries.filter(entry => !entry.name.startsWith('.') && !entry.isSymbolicLink());
    found.push(
      ...visible
        .filter(entry => entry.isFile() && nameMatches({ fileName: entry.name, query }))
        .map(entry => join(folder.path, entry.name)),
    );
    if (folder.depth < SUBFOLDER_DEPTH) {
      queue.push(
        ...visible
          .filter(entry => entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name))
          .map(entry => ({ path: join(folder.path, entry.name), depth: folder.depth + 1 })),
      );
    }
  }
  return found;
};

const describe = async (path: string): Promise<readonly FoundFile[]> =>
  stat(path)
    .then(stats => [{ path, sizeBytes: stats.size, modified: stats.mtime }])
    .catch(() => []);

export type FindResult = { readonly matches: readonly FoundFile[]; readonly total: number };

/** The files in the search folders whose names match the query, newest first. */
export const findFiles =
  ({ folders }: { folders: readonly SearchFolder[] }) =>
  async (query: string): Promise<FindResult> => {
    const paths = await matchingFiles({ roots: folders.map(folder => folder.path), query });
    const described = (await Promise.all(paths.map(describe))).flat();
    const newestFirst = [...described].sort((a, b) => b.modified.getTime() - a.modified.getTime());
    return { matches: newestFirst.slice(0, MAX_RESULTS), total: newestFirst.length };
  };

const formatDate = (date: Date): string => date.toISOString().slice(0, 10);

export const formatFindResults = ({
  query,
  result: { matches, total },
  folders,
  maxFileBytes,
}: {
  query: string;
  result: FindResult;
  folders: readonly SearchFolder[];
  maxFileBytes: number;
}): string => {
  const searched = [...new Set(folders.map(folder => folder.label))].join(', ') || 'no folders (none were found)';
  if (matches.length === 0) {
    return `No file named like "${query}" in ${searched}. Try a shorter word from the file name, or ask the expert where the file is.`;
  }
  const lines = matches.map(file => {
    const tooBig = file.sizeBytes > maxFileBytes ? ', too large to upload' : '';
    return `- ${file.path} (${formatSize(file.sizeBytes)}, modified ${formatDate(file.modified)}${tooBig})`;
  });
  return [
    `${total} file${total === 1 ? '' : 's'} named like "${query}" in ${searched}, newest first${total > matches.length ? `; the ${matches.length} newest shown, so a more specific name narrows it` : ''}:`,
    ...lines,
    'Ask the expert which one they mean, by name, folder and date, before uploading it.',
  ].join('\n');
};
