/**
 * useDeepLStyles.ts
 * Loads the style rule lists of the user's DeepL account for the settings.
 */

import { useEffect, useState } from 'react';
import type { DeepLStyleList } from '../../../utils/translation/DeepLStyles';

const CORS_PROXY = 'https://cors-proxy.datocms.com';

/** The most lists that DeepL gives in one page. */
const PAGE_SIZE = 25;

/** A stop in case the pages never end: 1,000 lists. */
const MAX_PAGES = 40;

export type DeepLStylesState = {
  status: 'idle' | 'loading' | 'success' | 'error';
  styles: DeepLStyleList[];
};

const isStyleList = (value: unknown): value is DeepLStyleList => {
  const entry = value as Partial<DeepLStyleList> | null;
  return (
    typeof entry?.style_id === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.language === 'string'
  );
};

/** One page of lists. The proxy can relay a DeepL error with HTTP 200. */
async function fetchPage(
  page: number,
  apiKey: string,
  useFree: boolean,
  signal: AbortSignal,
): Promise<unknown[]> {
  const host = useFree ? 'api-free.deepl.com' : 'api.deepl.com';
  const url = `https://${host}/v3/style_rules?page=${page}&page_size=${PAGE_SIZE}`;
  const res = await fetch(`${CORS_PROXY}/?url=${encodeURIComponent(url)}`, {
    headers: { Authorization: `DeepL-Auth-Key ${apiKey}` },
    signal,
  });
  const json: { style_rules?: unknown } | null = await res.json();
  if (!res.ok || !Array.isArray(json?.style_rules)) {
    throw new Error(`Unexpected DeepL answer (HTTP ${res.status})`);
  }
  return json.style_rules;
}

/** Every list of the account, page by page. */
async function fetchStyles(
  apiKey: string,
  useFree: boolean,
  signal: AbortSignal,
  page = 0,
): Promise<DeepLStyleList[]> {
  const entries = await fetchPage(page, apiKey, useFree, signal);
  const styles = entries.filter(isStyleList);
  return entries.length < PAGE_SIZE || page + 1 >= MAX_PAGES
    ? styles
    : [...styles, ...(await fetchStyles(apiKey, useFree, signal, page + 1))];
}

/**
 * The style rule lists of a DeepL account.
 *
 * @param apiKey - The DeepL key; empty to load nothing.
 * @param useFree - Whether the key is of the Free plan.
 * @returns The lists, how their request went, and a way to ask again.
 */
export function useDeepLStyles(
  apiKey: string,
  useFree: boolean,
): DeepLStylesState & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DeepLStylesState>({
    status: 'idle',
    styles: [],
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads the lists again
  useEffect(() => {
    if (!apiKey) {
      setState({ status: 'idle', styles: [] });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading', styles: [] });

    const load = async () => {
      let next: DeepLStylesState;
      try {
        const styles = await fetchStyles(apiKey, useFree, controller.signal);
        next = { status: 'success', styles };
      } catch {
        next = { status: 'error', styles: [] };
      }
      if (!controller.signal.aborted) setState(next);
    };
    void load();
    return () => controller.abort();
  }, [apiKey, useFree, attempt]);

  return { ...state, retry: () => setAttempt((count) => count + 1) };
}
