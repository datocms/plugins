import {
  baseRomanization,
  baseRules,
  localeRomanization,
  localeRules,
  type Rule,
} from './rules.ts';

export type CustomReplacement = {
  find: string;
  replaceWith: string;
};

export type SlugifyOptions = {
  /** BCP 47 tag of the title's language, such as `de` or `de-CH`. */
  locale: string;
  /** Plain-text replacements, matched before any other rule and ignoring case. */
  customReplacements?: readonly CustomReplacement[];
  /** Keeps non-Latin scripts instead of romanizing them or giving up. */
  shouldKeepNonLatin?: boolean;
  /**
   * Longest slug to return, cut between words where possible. Defaults to 80
   * characters, or 40 outside ASCII, where URLs encode each one as several.
   */
  maxLength?: number;
};

const ASCII_MAX_LENGTH = 80;
const NON_ASCII_MAX_LENGTH = 40;

const latinLetters = /\p{Script=Latin}/gu;
const otherLetters = /(?![\p{Script=Latin}\p{Script=Common}])\p{L}/gu;

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

const normalize = (text: string) => text.normalize('NFC').toLowerCase();

/** Greek accents say nothing about spelling, but a diaeresis splits αϋ. */
const stripGreekAccents = (text: string) =>
  text
    .normalize('NFD')
    .replace(/(?<=\p{Script=Greek}\p{M}*)(?!\u0308)\p{M}/gu, '')
    .normalize('NFC');

const count = (text: string, pattern: RegExp) =>
  text.match(pattern)?.length ?? 0;

/** Lists a tag and its parents: `de-Latn-CH`, `de-Latn`, `de`. */
const localeChain = (locale: string): string[] => {
  const subtags = locale.replaceAll('_', '-').split('-');

  return subtags.map((_, index) =>
    subtags.slice(0, subtags.length - index).join('-'),
  );
};

/** Turns `&` between spaces into the local "and", or drops it if unknown. */
const ampersandRules = (locale: string): Rule[] => {
  // Without this check, Intl silently falls back to the browser's language.
  if (Intl.ListFormat.supportedLocalesOf(locale).length === 0) {
    return [];
  }

  const separator = new Intl.ListFormat(locale, { type: 'conjunction' })
    .formatToParts(['a', 'b'])
    .find(({ type }) => type === 'literal')?.value;
  const word = separator?.match(/^\s(\p{L}+)\s$/u)?.[1];

  return word ? [['(?<=\\s)&(?=\\s)', word]] : [];
};

/**
 * Joins thousands (1.000 → 1000) but not the locale's decimals (3,5 → 3-5).
 * Spaces stay hyphens (1 000 → 1-000): they can also separate two numbers.
 */
const thousandsRule = (locale: string): Rule => {
  const isSupported = Intl.NumberFormat.supportedLocalesOf(locale).length > 0;
  const decimal = new Intl.NumberFormat(isSupported ? locale : 'en')
    .formatToParts(1.5)
    .find(({ type }) => type === 'decimal')?.value;
  const separators = ['.', ',', "'", '’']
    .filter((separator) => separator !== decimal)
    .join('');

  return [
    `(?<=(?<![\\d.,])[1-9]\\d{0,2}(?:[${separators}]\\d{3})*)[${separators}](?=\\d{3}(?!\\d))`,
    '',
  ];
};

type Matcher = {
  pattern: RegExp;
  replacements: readonly string[];
};

const buildMatcher = (rules: readonly Rule[]): Matcher => ({
  pattern: new RegExp(rules.map(([pattern]) => `(${pattern})`).join('|'), 'gu'),
  replacements: rules.map(([, replacement]) => replacement),
});

/** Applies every rule in one pass, so no rule sees another rule's output. */
const applyRules = (title: string, { pattern, replacements }: Matcher) =>
  title.replace(pattern, (...args) => {
    const matchedIndex = replacements.findIndex(
      (_, index) => args[index + 1] !== undefined,
    );

    return replacements[matchedIndex];
  });

/**
 * Converts the letters of the replacements themselves. The single pass never
 * revisits its output, so the ə of the Azerbaijani "və" would be lost.
 */
const withPlainReplacements = (
  rules: readonly Rule[],
  letterRules: readonly Rule[],
): Rule[] =>
  rules.map(([pattern, replacement]) => [
    pattern,
    applyRules(normalize(replacement), buildMatcher(letterRules)),
  ]);

const builtInRulesByLocale = new Map<string, readonly Rule[]>();

const builtInRulesFor = (
  locale: string,
  shouldRomanize: boolean,
): readonly Rule[] => {
  const cacheKey = `${locale} ${shouldRomanize}`;
  const cached = builtInRulesByLocale.get(cacheKey);

  if (cached) {
    return cached;
  }

  const chain = localeChain(locale);
  const letterRules = [
    ...chain.flatMap((tag) => localeRules[tag] ?? []),
    ...(shouldRomanize
      ? chain.flatMap((tag) => localeRomanization[tag] ?? [])
      : []),
    ...baseRules,
    ...(shouldRomanize ? baseRomanization : []),
  ];
  const rules = [
    ...withPlainReplacements(ampersandRules(chain[0]), letterRules),
    thousandsRule(chain[0]),
    ...letterRules,
  ];
  builtInRulesByLocale.set(cacheKey, rules);

  return rules;
};

const customRules = (replacements: readonly CustomReplacement[]): Rule[] =>
  replacements
    .filter(({ find }) => find !== '')
    .map(
      ({ find, replaceWith }): Rule => [
        escapeRegExp(normalize(find)),
        replaceWith,
      ],
    )
    .sort(([first], [second]) => second.length - first.length);

const truncate = (slug: string, maxLength: number) => {
  if (slug.length <= maxLength) {
    return slug;
  }

  const lastSeparator = slug.lastIndexOf('-', maxLength);

  if (lastSeparator > 0) {
    return slug.slice(0, lastSeparator);
  }

  // Scripts without spaces: cut between whole characters, marks included.
  const end = [...new Intl.Segmenter().segment(slug)].findLast(
    ({ index }) => index <= maxLength,
  )?.index;

  return slug.slice(0, end);
};

/**
 * Turns a title into a URL slug, following the conventions of its language.
 *
 * Returns an empty string when there is no good automatic slug: the title has
 * no letters or digits, or is mostly in a script we don't romanize.
 */
export const slugify = (
  title: string,
  {
    locale,
    customReplacements = [],
    shouldKeepNonLatin = false,
    maxLength,
  }: SlugifyOptions,
): string => {
  const builtInRules = builtInRulesFor(locale, !shouldKeepNonLatin);
  const matcher = buildMatcher([
    ...withPlainReplacements(customRules(customReplacements), builtInRules),
    ...builtInRules,
  ]);
  const normalizedTitle = shouldKeepNonLatin
    ? normalize(title)
    : stripGreekAccents(normalize(title));
  const text = applyRules(normalizedTitle, matcher)
    .normalize('NFKD')
    .replace(/(?<=\p{Script=Latin}\p{M}*)\p{M}/gu, '')
    .normalize('NFC')
    .toLowerCase();

  if (
    !shouldKeepNonLatin &&
    count(text, otherLetters) > count(text, latinLetters)
  ) {
    return '';
  }

  const separators = shouldKeepNonLatin
    ? /[^\p{L}\p{M}\p{N}]+/gu
    : /[^a-z0-9]+/g;

  const slug = text.replace(separators, '-').replace(/^-|-$/g, '');
  const defaultMaxLength = /^[a-z0-9-]*$/.test(slug)
    ? ASCII_MAX_LENGTH
    : NON_ASCII_MAX_LENGTH;

  return truncate(slug, maxLength ?? defaultMaxLength);
};
