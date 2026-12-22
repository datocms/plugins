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

/** DeepL's answer to a `style_id` that is deleted or of another language. */
export const isStyleNotFound = (message: string): boolean =>
  /style.*not (found|supported)/i.test(message);
