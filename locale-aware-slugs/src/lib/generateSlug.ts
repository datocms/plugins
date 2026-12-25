import { slugify } from '../slugify';
import type { LocalizedReplacement } from './parameters';
import { isNonAsciiSlugAllowed } from './slugFormat';

type GenerateSlugOptions = {
  title: string;
  locale: string;
  validators: Record<string, unknown>;
  shouldKeepNonLatin: boolean;
  customReplacements: readonly LocalizedReplacement[];
};

/**
 * Makes a slug that the field accepts. If a slug in the original script would
 * be rejected, falls back to romanization, and to an empty slug after that.
 */
const makeSlug = ({
  title,
  locale,
  validators,
  shouldKeepNonLatin,
  customReplacements,
}: GenerateSlugOptions): string => {
  const options = {
    locale,
    customReplacements: customReplacements.filter(
      ({ locales }) => locales.length === 0 || locales.includes(locale),
    ),
  };

  if (shouldKeepNonLatin) {
    const slug = slugify(title, { ...options, shouldKeepNonLatin });

    if (/^[a-z0-9-]*$/.test(slug) || isNonAsciiSlugAllowed(slug, validators)) {
      return slug;
    }
  }

  return slugify(title, options);
};

/**
 * Same as `makeSlug`, but an unexpected error gives an empty slug: the field
 * stays usable and asks the editor to type one.
 */
export const generateSlug = (options: GenerateSlugOptions): string => {
  try {
    return makeSlug(options);
  } catch (error) {
    console.error('Locale-aware slugs: could not make a slug', error);
    return '';
  }
};
