/**
 * useDeepLTargets.ts
 * Loads DeepL's current target languages for the settings, so a variant that
 * DeepL adds can be picked before the plugin knows it. The built-in list
 * stands in until it loads, and when it can't.
 */

import { useEffect, useState } from 'react';
import { DEEPL_TARGETS } from '../../../utils/translation/DeepLMap';

const CORS_PROXY = 'https://cors-proxy.datocms.com';

/** The target codes of a `/v3/languages` answer, or null when it isn't one. */
export function parseTargets(json: unknown): string[] | null {
  if (!Array.isArray(json)) return null;
  const targets = json
    .filter(
      (entry): entry is { lang: string } =>
        typeof entry?.lang === 'string' && entry.usable_as_target === true,
    )
    .map((entry) => entry.lang);
  return targets.length > 0 ? targets : null;
}

/**
 * DeepL's target languages.
 *
 * @param apiKey - The DeepL key; empty to use the built-in list.
 * @param useFree - Whether the key is of the Free plan.
 * @returns The language codes, as DeepL writes them ("en-GB").
 */
export function useDeepLTargets(
  apiKey: string,
  useFree: boolean,
): readonly string[] {
  const [targets, setTargets] = useState(DEEPL_TARGETS);

  useEffect(() => {
    if (!apiKey) return;
    const controller = new AbortController();
    const host = useFree ? 'api-free.deepl.com' : 'api.deepl.com';
    const url = `https://${host}/v3/languages?resource=translate_text`;

    const load = async () => {
      try {
        const res = await fetch(
          `${CORS_PROXY}/?url=${encodeURIComponent(url)}`,
          {
            headers: { Authorization: `DeepL-Auth-Key ${apiKey}` },
            signal: controller.signal,
          },
        );
        const loaded = parseTargets(await res.json());
        if (loaded && !controller.signal.aborted) setTargets(loaded);
      } catch {
        // The built-in list stays. A bad key is the error of the key field.
      }
    };
    void load();
    return () => controller.abort();
  }, [apiKey, useFree]);

  return targets;
}
