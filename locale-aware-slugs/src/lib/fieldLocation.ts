type FieldLocation = {
  /** Language of the slug: the primary one if nothing around it is localized. */
  locale: string;
  /** Path of a sibling field, with the locale if that field is localized. */
  siblingPath: (apiKey: string, isLocalized: boolean) => string;
};

/**
 * Reads a form path such as `slug`, `slug.de` or `content.de.0.slug`. Only the
 * fields of the record itself can be localized, so a locale is always second.
 */
export const locateField = (
  fieldPath: string,
  isLocalized: boolean,
  locales: readonly string[],
): FieldLocation => {
  const segments = fieldPath.split('.');
  const locale = locales.includes(segments[1]) ? segments[1] : locales[0];
  const parentSegments = segments.slice(0, isLocalized ? -2 : -1);

  return {
    locale,
    siblingPath: (apiKey, isSiblingLocalized) =>
      [...parentSegments, apiKey, ...(isSiblingLocalized ? [locale] : [])].join(
        '.',
      ),
  };
};

/** Reads a value from the form with a dotted path. */
export const readPath = (values: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, segment) =>
        (value as Record<string, unknown> | null | undefined)?.[segment],
      values,
    );
