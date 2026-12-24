import type { CustomReplacement } from '../slugify';

/** A custom replacement, for every language unless it lists some. */
export type LocalizedReplacement = CustomReplacement & {
  locales: string[];
};

/** Settings of the plugin, shared by all its fields. */
export type PluginParameters = {
  customReplacements: LocalizedReplacement[];
};

/**
 * Settings of one field. The first two keep the names that the built-in slug
 * editor uses, because the CMS and other plugins read them.
 */
export type FieldParameters = {
  url_prefix: string | null;
  placeholder: string | null;
  shouldKeepNonLatin: boolean;
};

export const readPluginParameters = (
  parameters: Record<string, unknown> | null,
): PluginParameters => ({
  customReplacements: [],
  ...parameters,
});

export const readFieldParameters = (
  parameters: Record<string, unknown>,
): FieldParameters => ({
  url_prefix: null,
  placeholder: null,
  shouldKeepNonLatin: false,
  ...parameters,
});
