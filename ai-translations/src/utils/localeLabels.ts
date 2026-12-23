/**
 * localeLabels.ts
 * Locale labels built on Intl only, so that the plugin entry can use them
 * without loading the locale-codes table.
 */

// "standard" names the region apart from the language: "English (United
// Kingdom)", not "British English"
const localeNames = new Intl.DisplayNames(['en'], {
  type: 'language',
  languageDisplay: 'standard',
  fallback: 'none',
});

/**
 * The one format for a locale in every text and picker of the plugin: its
 * English name, without the code.
 *
 * - `"en"` → `"English"`
 * - `"es-ES"` → `"Spanish (Spain)"`
 * - `"pt-BR"` → `"Portuguese (Brazil)"`
 * - `"zh-Hant"` → `"Chinese (Traditional)"`
 *
 * Falls back to the input on environments without `Intl.DisplayNames` or
 * for malformed tags, so it's safe to call on arbitrary user data.
 *
 * @param localeCode - BCP 47 locale tag.
 * @returns A friendly English label for the locale.
 */
export function formatLocaleLabel(localeCode: string): string {
  try {
    return localeNames.of(localeCode) ?? localeCode;
  } catch {
    return localeCode;
  }
}

const listFormat = new Intl.ListFormat('en', {
  style: 'long',
  type: 'conjunction',
});

/**
 * A list for a sentence of the plugin's English texts: "Italian, German,
 * and French".
 *
 * @param items - The parts of the list.
 * @returns The parts joined with commas and "and".
 */
export function formatList(items: readonly string[]): string {
  return listFormat.format(items);
}
