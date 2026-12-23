/**
 * useDeepLStyles.ts
 * Loads the style rule lists of the user's DeepL account for the settings.
 */

import { useEffect, useState } from 'react';
import { fetchDeepLStyles } from '@/utils/translation/checkDeepLStyles';
import type { DeepLStyleList } from '@/utils/translation/DeepLStyles';

export type DeepLStylesState = {
  status: 'idle' | 'loading' | 'success' | 'error';
  styles: DeepLStyleList[];
};

/** The lists, and a way to ask for them again. */
export type LoadedDeepLStyles = DeepLStylesState & { retry: () => void };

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
): LoadedDeepLStyles {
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
        const styles = await fetchDeepLStyles(
          apiKey,
          useFree ? 'https://api-free.deepl.com' : 'https://api.deepl.com',
          controller.signal,
        );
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
