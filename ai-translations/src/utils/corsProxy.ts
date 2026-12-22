/** DatoCMS's CORS proxy, for the APIs that a browser can't call directly. */
const CORS_PROXY_URL = 'https://cors-proxy.datocms.com';

/**
 * The address that reaches an API through the CORS proxy.
 *
 * @param url - The full URL of the API request, query included.
 * @returns The URL to fetch instead.
 */
export const viaCorsProxy = (url: string): string =>
  `${CORS_PROXY_URL}/?url=${encodeURIComponent(url)}`;
