/**
 * localeLabels.ts
 * Locale labels built on Intl only, so that the plugin entry can use them
 * without loading the locale-codes table.
 */

/**
 * Canonical plain-text locale label used by every user-facing string in the
 * plugin (dropdown labels, alerts, toasts, progress messages, modal header,
 * sidebar select options).
 *
 * Format: `"<Friendly Name> [<locale-code>]"`, e.g. `"English [en]"`,
 * `"Spanish (Spain) [es-ES]"`, `"Portuguese (Brazil) [pt-BR]"`.
 *
 * Backed by `formatLocaleLabel` (Intl.DisplayNames) so the friendly part
 * matches what the bulk page's locale chips show next to their code badges.
 *
 * @param localeCode - BCP 47 locale tag.
 * @returns Formatted string with name and code.
 */
export function formatLocaleWithCode(localeCode: string): string {
  const name = formatLocaleLabel(localeCode);
  return `${name} [${localeCode}]`;
}

/**
 * Resolves a BCP 47 locale tag to a friendly English label using only the
 * `Intl.DisplayNames` API. Plain string, no markup — render the locale code
 * separately if you want it styled.
 *
 * - `"en"` → `"English"`
 * - `"es-ES"` → `"Spanish (Spain)"`
 * - `"pt-BR"` → `"Portuguese (Brazil)"`
 *
 * Falls back to the input on environments without `Intl.DisplayNames` or
 * for malformed tags, so it's safe to call on arbitrary user data.
 *
 * @param localeCode - BCP 47 locale tag.
 * @returns A friendly English label for the locale.
 */
export function formatLocaleLabel(localeCode: string): string {
  try {
    const [lang, region] = localeCode.split('-');
    if (!lang) return localeCode;

    const languageName = new Intl.DisplayNames(['en'], {
      type: 'language',
    }).of(lang);
    if (!languageName) return localeCode;

    if (region) {
      const regionName = new Intl.DisplayNames(['en'], { type: 'region' }).of(
        region.toUpperCase(),
      );
      if (regionName) return `${languageName} (${regionName})`;
    }

    return languageName;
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
