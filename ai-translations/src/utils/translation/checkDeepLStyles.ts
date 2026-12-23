/**
 * checkDeepLStyles.ts
 * The style rule lists of a DeepL account, and the check of the picked ones
 * before a translation starts.
 */

import type { ctxParamsType } from '@/entrypoints/Config/ctxParams';
import { viaCorsProxy } from '@/utils/corsProxy';
import { formatList, formatLocaleLabel } from '@/utils/localeLabels';
import { toDeepLTarget } from './DeepLMap';
import {
  type DeepLStyleList,
  STYLE_ERROR_LEAD,
  unusableStyleLocales,
} from './DeepLStyles';
import { extractVendorCredentials } from './providerCredentials';
import { ProviderError } from './types';

/** The most lists that DeepL gives in one page. */
const PAGE_SIZE = 25;

/** A stop in case the pages never end: 1,000 lists. */
const MAX_PAGES = 40;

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
  baseUrl: string,
  signal: AbortSignal | undefined,
): Promise<unknown[]> {
  const url = `${baseUrl}/v3/style_rules?page=${page}&page_size=${PAGE_SIZE}`;
  const res = await fetch(viaCorsProxy(url), {
    headers: { Authorization: `DeepL-Auth-Key ${apiKey}` },
    signal,
  });
  const json: { style_rules?: unknown } | null = await res.json();
  if (!res.ok || !Array.isArray(json?.style_rules)) {
    throw new Error(`Unexpected DeepL answer (HTTP ${res.status})`);
  }
  return json.style_rules;
}

/**
 * Loads every style rule list of an account, page by page.
 *
 * @param apiKey - The DeepL key.
 * @param baseUrl - The DeepL API of the key's plan.
 * @param signal - Aborts the requests.
 */
export async function fetchDeepLStyles(
  apiKey: string,
  baseUrl: string,
  signal?: AbortSignal,
  page = 0,
): Promise<DeepLStyleList[]> {
  const entries = await fetchPage(page, apiKey, baseUrl, signal);
  const styles = entries.filter(isStyleList);
  return entries.length < PAGE_SIZE || page + 1 >= MAX_PAGES
    ? styles
    : [
        ...styles,
        ...(await fetchDeepLStyles(apiKey, baseUrl, signal, page + 1)),
      ];
}

/**
 * The error of style rules that DeepL can't use. It stops a whole run.
 *
 * @param locales - The project locales that they were picked for.
 */
export const styleRulesError = (locales: readonly string[]): ProviderError =>
  new ProviderError(
    `${STYLE_ERROR_LEAD} ${formatList(locales.map(formatLocaleLabel))} were deleted, or are for another language. Pick others in the plugin settings.`,
    400,
    'deepl',
  );

/**
 * Throws before a run starts when DeepL can't use the style rules picked for
 * its locales, so that no record is translated first. Does nothing when the
 * lists don't load: DeepL checks them again with every translation.
 *
 * @param pluginParams - The plugin settings.
 * @param toLocales - The project locales to translate into.
 * @param signal - Aborts the check.
 */
export async function checkDeepLStyles(
  pluginParams: ctxParamsType,
  toLocales: readonly string[],
  signal?: AbortSignal,
): Promise<void> {
  const { deeplStyles = {}, deeplLocales } = pluginParams;
  const credentials = extractVendorCredentials(pluginParams);
  if (
    credentials?.vendor !== 'deepl' ||
    !toLocales.some((locale) => deeplStyles[locale])
  ) {
    return;
  }
  const styles = await fetchDeepLStyles(
    credentials.apiKey,
    credentials.baseUrl,
    signal,
  ).catch(() => undefined);
  const unusable =
    styles &&
    unusableStyleLocales(toLocales, deeplStyles, styles, (locale) =>
      toDeepLTarget(locale, deeplLocales),
    );
  if (unusable?.length) throw styleRulesError(unusable);
}
