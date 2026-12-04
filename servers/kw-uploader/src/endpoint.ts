export type EndpointCheck = { readonly ok: true; readonly base: string } | { readonly ok: false; readonly reason: string };

const REFUSED =
  'That upload endpoint is not an Askable address, so nothing was sent. Use the endpoint agentic_coding_start_task_upload returned, unchanged.';

/** `URL.parse` needs Node 22; Claude Desktop's bundled runtime may be older. */
export const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/**
 * Accepts only an endpoint on a pinned Spark origin, without credentials, query or fragment, and
 * returns it without a trailing slash so `/request` and `/confirm` can be appended.
 */
export const checkEndpoint = ({
  endpoint,
  allowedOrigins,
  requireHttps,
}: {
  endpoint: string;
  allowedOrigins: readonly string[];
  requireHttps: boolean;
}): EndpointCheck => {
  const url = parseUrl(endpoint.trim());
  if (url === null) return { ok: false, reason: REFUSED };
  const httpsOrTest = url.protocol === 'https:' || (!requireHttps && url.protocol === 'http:');
  const plain = url.username === '' && url.password === '' && url.search === '' && url.hash === '';
  if (!httpsOrTest || !plain || !allowedOrigins.includes(url.origin)) return { ok: false, reason: REFUSED };
  return { ok: true, base: `${url.origin}${url.pathname.replace(/\/+$/, '')}` };
};
