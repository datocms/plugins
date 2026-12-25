type Validators = Record<string, unknown>;

type SlugFormat = {
  predefined_pattern?: string | null;
  custom_pattern?: string | null;
};

const nonLatinSamples = ['привет', 'αθήνα', '東京', 'مرحبا', 'नमस्ते', '서울'];

/** Converts a Ruby pattern, or returns null when JavaScript can't run it. */
const toJavaScriptPattern = (rubyPattern: string): RegExp | null => {
  if (rubyPattern.includes('[[:')) {
    return null;
  }

  const source = rubyPattern
    .replaceAll('\\A', '^')
    .replace(/\\[zZ]/g, '$')
    .replaceAll('\\h', '[0-9a-fA-F]');

  try {
    return new RegExp(source, 'u');
  } catch {
    return null;
  }
};

/** Tells whether a non-ASCII slug passes the field's "specific pattern" validation. */
export const isNonAsciiSlugAllowed = (
  slug: string,
  validators: Validators,
): boolean => {
  const format = validators.slug_format as SlugFormat | null | undefined;

  if (!format) {
    return true;
  }

  return format.custom_pattern
    ? (toJavaScriptPattern(format.custom_pattern)?.test(slug) ?? false)
    : false;
};

/** Tells whether the field accepts slugs in at least one non-Latin script. */
export const isNonLatinAllowed = (validators: Validators): boolean =>
  nonLatinSamples.some((sample) => isNonAsciiSlugAllowed(sample, validators));

/** Tells whether a language is normally written in a non-Latin script. */
export const isNonLatinLocale = (locale: string): boolean =>
  new Intl.Locale(locale.replaceAll('_', '-')).maximize().script !== 'Latn';
