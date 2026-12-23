/**
 * DeepLStyles.ts
 * ------------------------------------------------------
 * DeepL style rules: lists of formatting rules and instructions that the
 * customer writes in their DeepL account, each for one language. A
 * translation sends the `style_id` of the list picked for its target locale.
 */

/** The user's picks: the `style_id` of each project locale. */
export type DeepLStyleChoices = Record<string, string>;

/** A style rule list of the DeepL account. */
export interface DeepLStyleList {
  style_id: string;
  name: string;
  /** The language it is for: "en" or "en-GB". */
  language: string;
}

/**
 * Whether DeepL accepts a style list for a target: the same language, or the
 * base language of a variant. An "en-GB" list doesn't work for "en".
 *
 * @param language - The language of the list.
 * @param target - The DeepL language to translate into.
 */
export const isStyleForTarget = (language: string, target: string): boolean => {
  const style = language.toLowerCase();
  const code = target.toLowerCase();
  return style === code || style === code.split('-')[0];
};

/**
 * The locales whose picked list DeepL can't use: it is deleted, or for
 * another variant.
 *
 * @param locales - The project locales to check.
 * @param choices - The style picked for each locale.
 * @param styles - The lists of the DeepL account.
 * @param targetOf - The DeepL language that a locale is translated into.
 */
export const unusableStyleLocales = (
  locales: readonly string[],
  choices: DeepLStyleChoices,
  styles: readonly DeepLStyleList[],
  targetOf: (locale: string) => string,
): string[] =>
  locales.filter((locale) => {
    const choice = choices[locale];
    const style = styles.find(({ style_id }) => style_id === choice);
    return (
      Boolean(choice) &&
      !(style && isStyleForTarget(style.language, targetOf(locale)))
    );
  });

/**
 * The start of the plugin's error for a rejected style list. The layers above
 * the provider match errors by their message.
 */
export const STYLE_ERROR_LEAD = 'The style rules picked for';

/** DeepL's answer to a `style_id` that is deleted or of another language. */
export const isStyleNotFound = (message: string): boolean =>
  /style.*not (found|supported)/i.test(message);
