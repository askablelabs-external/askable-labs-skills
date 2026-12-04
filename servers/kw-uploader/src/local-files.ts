import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';

export type LocalFile = {
  readonly path: string;
  readonly name: string;
  readonly sizeBytes: number;
};

export type FileProblem = {
  readonly path: string;
  readonly name: string;
  readonly reason: string;
};

export type FileCheck =
  | { readonly ok: true; readonly file: LocalFile }
  | { readonly ok: false; readonly problem: FileProblem };

const MEBIBYTE = 1024 * 1024;

export const formatSize = (bytes: number): string =>
  bytes >= MEBIBYTE ? `${(bytes / MEBIBYTE).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const expandHome = ({ home, path }: { home: string; path: string }): string => {
  if (path === '~') return home;
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(home, path.slice(2));
  return path;
};

/** A hidden file or folder anywhere on the path (`~/.ssh/…`, `.env`) holds settings and secrets, never task files. */
export const hasHiddenPart = (path: string): boolean =>
  path
    .split(/[\\/]/)
    .filter(part => part !== '')
    .some(part => part.startsWith('.'));

export const isInside = ({ parent, child }: { parent: string; child: string }): boolean => {
  const fromParent = relative(parent, child);
  return fromParent !== '' && !fromParent.startsWith('..') && !isAbsolute(fromParent);
};

const errorCode = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;

const refused = (path: string, reason: string): FileCheck => ({
  ok: false,
  problem: { path, name: basename(path) || path, reason },
});

const settle = async <T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> =>
  promise.then(
    value => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

const unreadable = (path: string, error: unknown): FileCheck =>
  errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR'
    ? refused(path, 'there is no file at that path on this computer')
    : refused(path, 'this computer did not allow the file to be read');

/**
 * Checks one path before anything is sent. It must be a visible, non-empty regular file within the
 * size limit whose real location, after following any link, is inside the expert's home folder:
 * that keeps system files and anything a link points at elsewhere out of reach of a prompt.
 */
export const checkLocalFile =
  ({ home, maxFileBytes }: { home: string; maxFileBytes: number }) =>
  async (rawPath: string): Promise<FileCheck> => {
    const trimmed = rawPath.trim();
    if (trimmed === '') return refused(rawPath, 'the path is empty');
    const expanded = expandHome({ home, path: trimmed });
    if (!isAbsolute(expanded)) return refused(trimmed, 'it is not a full path; use find_files to get one');
    const path = resolve(expanded);
    if (hasHiddenPart(path)) return refused(path, 'hidden files and folders are never uploaded');

    const real = await settle(realpath(path));
    if (!real.ok) return unreadable(path, real.error);
    const realHome = await realpath(home).catch(() => home);
    if (!isInside({ parent: realHome, child: real.value })) {
      return refused(path, 'it is outside your home folder, so it is not uploaded');
    }
    if (hasHiddenPart(relative(realHome, real.value))) return refused(path, 'it points to a hidden file or folder');

    const found = await settle(stat(real.value));
    if (!found.ok) return unreadable(path, found.error);
    if (found.value.isDirectory()) return refused(path, 'it is a folder, not a file');
    if (!found.value.isFile()) return refused(path, 'it is not an ordinary file');
    if (found.value.size === 0) return refused(path, 'the file is empty');
    if (found.value.size > maxFileBytes) {
      return refused(path, `it is ${formatSize(found.value.size)} and the limit is ${formatSize(maxFileBytes)}`);
    }
    return { ok: true, file: { path: real.value, name: basename(path), sizeBytes: found.value.size } };
  };
