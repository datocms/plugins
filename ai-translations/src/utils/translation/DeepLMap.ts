/**
 * DeepLMap.ts
 * ------------------------------------------------------
 * Maps the project's locales to DeepL's languages. DeepL reads base languages
 * only ("en"), and writes base languages plus a short list of variants
 * ("en-GB"), so sources and targets map differently. A target that DeepL has
 * no exact match for gets the closest variant of the same language, which the
 * user can change in the settings (`deeplLocales`).
 */

import { formatList, formatLocaleLabel } from '../localeLabels';

/** The user's picks: the DeepL language of each project locale. */
export type DeepLLocaleChoices = Record<string, string>;

/**
 * DeepL's target languages, from `GET /v3/languages?resource=translate_text`
 * (2026-12). The settings load the current list and fall back to this one.
 */
export const DEEPL_TARGETS: readonly string[] =
  'ace af an ar as ay az ba be bg bho bn br bs ca ceb ckb cs cy da de de-CH de-DE el en en-GB en-US eo es es-419 es-ES et eu fa fi fr fr-CA fr-FR ga gl gn gom gu ha he hi hr ht hu hy id ig is it ja jv ka kk kmr ko ky la lb lmo ln lt lv mai mg mi mk ml mn mr ms mt my nb ne nl oc om pa pag pam pl prs ps pt pt-BR pt-PT qu ro ru sa scn sk sl sq sr st su sv sw ta te tg th tk tl tn tr ts tt uk ur uz vi wo xh yi yue zh zh-Hans zh-Hant zu'.split(
    ' ',
  );

/** Languages that DeepL lists under another code. */
const LANGUAGE_ALIASES: Record<string, string> = {
  fil: 'tl',
  iw: 'he',
  no: 'nb',
};

/** What DeepL writes for a base language that it documents a default for. */
const DEFAULT_VARIANTS: Record<string, string> = {
  en: 'en-US',
  pt: 'pt-PT',
  zh: 'zh-Hans',
};

/*
 * Which variant is closest to a region that DeepL lacks. The groups are from
 * Unicode CLDR 49.1: `languageMatching` ($enUS, $americas) in
 * https://github.com/unicode-org/cldr/blob/release-49-1/common/supplemental/languageInfo.xml
 * and the regions of the Americas (019) in supplementalData.xml next to it.
 * © Unicode, Inc., https://www.unicode.org/license.txt
 */
const US_ENGLISH_REGIONS = 'AS CA GU MH MP PH PR UM US VI'.split(' ');
const AMERICAS_REGIONS =
  'AG AI AR AW BB BL BM BO BQ BR BS BV BZ CA CL CO CR CU CW DM DO EC FK GD GF GL GP GS GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PM PR PY SR SV SX TC TT US UY VC VE VG VI'.split(
    ' ',
  );

/** The variant for the regions of a group, and for all the others. */
const REGION_GROUPS: Record<
  string,
  { regions: string[]; inside: string; outside: string }
> = {
  en: { regions: US_ENGLISH_REGIONS, inside: 'en-US', outside: 'en-GB' },
  es: { regions: AMERICAS_REGIONS, inside: 'es-419', outside: 'es-ES' },
  pt: { regions: AMERICAS_REGIONS, inside: 'pt-BR', outside: 'pt-PT' },
};

/**
 * How a project locale maps to DeepL:
 * - `exact`: DeepL has it, or the same language under another code
 *   (`zh-TW` → `zh-Hant`, `it-IT` → `it`).
 * - `default`: a base language with variants (`en`): DeepL picks one.
 * - `closest`: DeepL lacks the region, and has others (`en-AU` → `en-GB`).
 * - `override`: DeepL has it, and the user's pick is another variant.
 * - `base`: DeepL has no regions for the language (`nl-BE` → `nl`).
 * - `unsupported`: DeepL doesn't have the language.
 */
export type DeepLMatch =
  | 'exact'
  | 'default'
  | 'closest'
  | 'override'
  | 'base'
  | 'unsupported';

export interface DeepLTarget {
  /** The DeepL language to translate into. */
  code: string;
  match: DeepLMatch;
  /** The variants the user can pick from; empty when there is no choice. */
  variants: string[];
  /** Whether the saved settings have a pick for the locale. */
  isChosen: boolean;
}

/** The language part of a locale tag, lowercased: "pt-BR" → "pt". */
const languageOf = (locale: string): string =>
  locale.split('-')[0].toLowerCase();

/** The DeepL code of the locale's language: "no-NO" → "nb". */
const baseOf = (locale: string): string => {
  const language = languageOf(locale);
  return LANGUAGE_ALIASES[language] ?? language;
};

/** The full form of a tag ("zh-TW" → "zh-Hant-TW"), or null if malformed. */
const expand = (locale: string): Intl.Locale | null => {
  try {
    return new Intl.Locale(locale).maximize();
  } catch {
    return null;
  }
};

/**
 * The variant closest to a locale that DeepL lacks. CLDR has no groups for
 * French and German: they get the variant of the main region (fr-FR, de-DE).
 */
const closestVariant = (locale: Intl.Locale, variants: string[]): string => {
  const base = locale.language;
  const group = REGION_GROUPS[base];
  const closest = group
    ? group.regions.includes(locale.region ?? '')
      ? group.inside
      : group.outside
    : `${base}-${expand(base)?.region}`;
  return variants.includes(closest) ? closest : variants[0];
};

/** DeepL's variants of a language: "en" → en-GB, en-US. */
const variantsOf = (base: string, targets: readonly string[]): string[] =>
  targets.filter(
    (target) => target.includes('-') && languageOf(target) === base,
  );

/** The match without the user's pick. */
const suggestTarget = (
  locale: string,
  targets: readonly string[],
): Omit<DeepLTarget, 'isChosen'> => {
  const base = baseOf(locale);
  const variants = variantsOf(base, targets);
  const isRegional = locale.includes('-');

  const same = targets.find(
    (target) => target.toLowerCase() === locale.toLowerCase(),
  );
  if (same && isRegional) return { code: same, match: 'exact', variants: [] };
  if (!targets.includes(base)) {
    return { code: base, match: 'unsupported', variants: [] };
  }
  if (!isRegional) {
    return {
      code: base,
      match: variants.length > 0 ? 'default' : 'exact',
      variants,
    };
  }

  const expanded = expand(locale);
  // A malformed tag
  if (!expanded) return { code: base, match: 'base', variants: [] };
  // Chinese varies by script ("zh-TW" is zh-Hant), and a tag can say more
  // than DeepL's ("en-Latn-US" is en-US)
  const sameVariant = variants.find(
    (variant) =>
      variant === `${base}-${expanded.script}` ||
      variant === `${base}-${expanded.region}`,
  );
  if (sameVariant) return { code: sameVariant, match: 'exact', variants: [] };
  if (variants.length > 0) {
    return {
      code: closestVariant(expanded, variants),
      match: 'closest',
      variants,
    };
  }

  const isMainRegion =
    expanded.toString() === expand(languageOf(locale))?.toString();
  return { code: base, match: isMainRegion ? 'exact' : 'base', variants: [] };
};

/**
 * Resolves the DeepL language to translate a project locale into.
 *
 * @param locale - The project locale ("en-AU").
 * @param choices - The user's picks, from the settings.
 * @param targets - DeepL's target languages.
 * @returns The DeepL language, and how well it matches the locale.
 */
export function resolveDeepLTarget(
  locale: string,
  choices: DeepLLocaleChoices = {},
  targets: readonly string[] = DEEPL_TARGETS,
): DeepLTarget {
  const suggested = suggestTarget(locale, targets);
  const choice = choices[locale];
  // A pick is a variant of the same language. It may be one that DeepL added
  // after the built-in list.
  const isChosen = Boolean(choice) && languageOf(choice) === baseOf(locale);
  if (!isChosen) return { ...suggested, isChosen };
  if (suggested.match !== 'exact') {
    return { ...suggested, code: choice, isChosen };
  }
  // DeepL can add the exact variant after the user picked another: the pick
  // stays, and stays changeable
  return {
    code: choice,
    match: choice === suggested.code ? 'exact' : 'override',
    variants: variantsOf(baseOf(locale), targets),
    isChosen,
  };
}

/**
 * The `source_lang` of a project locale. DeepL rejects variants as a source.
 *
 * @param locale - The project locale ("en-GB").
 * @returns The DeepL source language ("EN").
 */
export function toDeepLSource(locale: string): string {
  return baseOf(locale).toUpperCase();
}

/**
 * The `target_lang` of a project locale.
 *
 * @param locale - The project locale ("en-AU").
 * @param choices - The user's picks, from the settings.
 * @returns The DeepL target language ("EN-GB").
 */
export function toDeepLTarget(
  locale: string,
  choices?: DeepLLocaleChoices,
): string {
  return resolveDeepLTarget(locale, choices).code.toUpperCase();
}

/**
 * The variant that DeepL writes for a target code: "en" → "en-US". A code
 * without a documented default stays as it is.
 */
export const effectiveVariant = (code: string): string =>
  DEFAULT_VARIANTS[code.toLowerCase()] ?? code;

/**
 * The picks to save. The closest matches are saved even when the user left
 * the suggestion, so a later change to DeepL's list can't change them. A base
 * language is saved only when the user picked a variant for it.
 *
 * @param locales - The project's locales.
 * @param choices - The picks in the form.
 * @param targets - DeepL's target languages.
 * @returns One entry per locale that needs a pick.
 */
export function choicesToSave(
  locales: readonly string[],
  choices: DeepLLocaleChoices,
  targets: readonly string[] = DEEPL_TARGETS,
): DeepLLocaleChoices {
  const saved: DeepLLocaleChoices = {};
  for (const locale of locales) {
    const { code, match: kind } = resolveDeepLTarget(locale, choices, targets);
    const isPickedVariant = kind === 'default' && code !== baseOf(locale);
    // Exact in the loaded list only: a translation reads the built-in one
    const isNewInDeepL =
      kind === 'exact' && resolveDeepLTarget(locale).code !== code;
    if (
      kind === 'closest' ||
      kind === 'override' ||
      isPickedVariant ||
      isNewInDeepL
    ) {
      saved[locale] = code;
    }
  }
  return saved;
}

/** Whether two sets of picks are the same, whatever their order. */
export const areSameChoices = (
  first: DeepLLocaleChoices,
  second: DeepLLocaleChoices,
): boolean => {
  const keys = Object.keys(first);
  return (
    keys.length === Object.keys(second).length &&
    keys.every((key) => first[key] === second[key])
  );
};

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** The English name of a DeepL language: "en-GB" → "British English". */
export function deepLLanguageName(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/** What a translation screen says about the picked target locales. */
export interface DeepLTargetNote {
  message: string;
  /** Whether a locale has no exact match and nobody confirmed the pick. */
  isWarning: boolean;
}

/**
 * Says which target locales DeepL writes in another variant, so that a
 * substitution is never silent.
 *
 * @param locales - The target locales of the translation.
 * @param params - The plugin parameters.
 * @returns The note, or undefined when there is nothing to say.
 */
export function deepLTargetNote(
  locales: readonly string[],
  params: { vendor?: string; deeplLocales?: DeepLLocaleChoices },
): DeepLTargetNote | undefined {
  if (params.vendor !== 'deepl') return undefined;

  const substitutions: string[] = [];
  const unsupported: string[] = [];
  let isWarning = false;
  for (const locale of locales) {
    const target = resolveDeepLTarget(locale, params.deeplLocales);
    const name = formatLocaleLabel(locale);
    if (target.match === 'unsupported') {
      unsupported.push(name);
      continue;
    }
    const written = effectiveVariant(target.code);
    // "fr" stays "fr": DeepL doesn't say which French it writes
    if (target.match === 'exact' || written === locale) continue;
    substitutions.push(`${name} as ${deepLLanguageName(written)}`);
    if (target.match === 'closest' && !target.isChosen) isWarning = true;
  }

  const sentences = [
    substitutions.length > 0 && `DeepL writes ${formatList(substitutions)}.`,
    unsupported.length > 0 &&
      `DeepL doesn't support ${formatList(unsupported)}.`,
  ].filter(Boolean);
  if (sentences.length === 0) return undefined;
  return {
    message: sentences.join(' '),
    isWarning: isWarning || unsupported.length > 0,
  };
}
