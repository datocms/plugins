/**
 * localeUtils.ts
 * Shared utilities for locale name formatting and display.
 */

import locale from 'locale-codes';
import {
  formatLocaleLabel as labelOf,
  formatLocaleWithCode as labelWithCode,
  formatList as listOf,
} from './localeLabels';

/**
 * Shorthand reference to locale-codes getByTag function.
 * Returns locale metadata by its BCP 47 tag.
 */
export const localeSelect = locale.getByTag;

/**
 * Returns a human-friendly display name for a locale code.
 * Attempts to use locale-codes library first, then falls back to Intl.DisplayNames.
 *
 * @param localeCode - BCP 47 locale tag (e.g., "en", "pt-BR", "zh-Hans").
 * @returns A display-friendly locale name.
 */
export function getLocaleName(localeCode: string): string {
  try {
    // First try locale-codes library
    const tag = locale.getByTag(localeCode);
    if (tag?.name) return tag.name;

    // Fall back to Intl.DisplayNames
    const [lang, region] = localeCode.split('-');
    const mapper = new Intl.DisplayNames(['en'], { type: 'language' });
    const languageName = mapper.of(lang);

    if (region) {
      return `${languageName} (${region})`;
    }

    return languageName || localeCode;
  } catch {
    return localeCode;
  }
}

// The labels live in ./localeLabels, free of locale-codes, so the plugin entry
// can use them without loading it.
export function formatLocaleWithCode(localeCode: string): string {
  return labelWithCode(localeCode);
}

export function formatLocaleLabel(localeCode: string): string {
  return labelOf(localeCode);
}

export function formatList(items: readonly string[]): string {
  return listOf(items);
}
