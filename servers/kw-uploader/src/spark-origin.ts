/**
 * The Spark origin the shipped bundle accepts. The build bakes it into the bundle as
 * `KW_UPLOADER_SPARK_ORIGIN`; a maintainer's dev build bakes in another origin instead.
 */
export const PRODUCTION_SPARK_ORIGIN = 'https://spark.platform.askable.com';

/** The build-time constant `config.ts` reads. Tests set it from `test/setup.ts`. */
export const SPARK_ORIGIN_GLOBAL = 'KW_UPLOADER_SPARK_ORIGIN';

/** Accepts only a bare https origin, such as `https://host.example`, and returns it normalised. */
export const httpsOriginOf = (value: string): string | null => {
  try {
    const url = new URL(value);
    const bare = url.pathname === '/' && url.search === '' && url.hash === '' && url.username === '' && url.password === '';
    return url.protocol === 'https:' && bare && value.replace(/\/$/, '') === url.origin ? url.origin : null;
  } catch {
    return null;
  }
};

/** The esbuild `define` that pins the bundle's allowlist to one origin. */
export const sparkOriginDefine = (origin: string): Record<string, string> => {
  const checked = httpsOriginOf(origin);
  if (checked === null) throw new Error(`Not a bare https origin: ${origin}`);
  return { [SPARK_ORIGIN_GLOBAL]: JSON.stringify(checked) };
};
