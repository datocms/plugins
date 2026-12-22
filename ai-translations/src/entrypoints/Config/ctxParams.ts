/**
 * ctxParams.ts
 * The plugin parameters and their runtime check, free of the UI so that the
 * plugin entry can read them without loading the config screen.
 */

import type { DeepLLocaleChoices } from '../../utils/translation/DeepLMap';
import type { DeepLStyleChoices } from '../../utils/translation/DeepLStyles';
import type { VendorId } from '../../utils/translation/types';

/**
 * The shape of the plugin parameters we store in DatoCMS.
 * These fields are updated on the plugin configuration screen
 * and used throughout the plugin for translation.
 */
export type ctxParamsType = {
  // Vendor selection and credentials
  vendor?: VendorId;
  gptModel: string; // The GPT model used for translations (OpenAI)
  apiKey: string; // The API key used to authenticate with OpenAI
  // Google (Gemini) settings
  googleApiKey?: string;
  geminiModel?: string;
  // Anthropic (Claude) settings
  anthropicApiKey?: string;
  anthropicModel?: string;
  // DeepL settings
  deeplApiKey?: string;
  deeplEndpoint?: 'auto' | 'pro' | 'free';
  deeplUseFree?: boolean;
  deeplFormality?: 'default' | 'more' | 'less';
  deeplPreserveFormatting?: boolean;
  deeplIgnoreTags?: string;
  deeplNonSplittingTags?: string;
  deeplSplittingTags?: string;
  deeplLocales?: DeepLLocaleChoices; // DeepL language of each project locale
  deeplStyles?: DeepLStyleChoices; // DeepL style rules of each project locale
  // DeepL glossary settings
  deeplGlossaryId?: string; // default glossary id (optional)
  deeplGlossaryPairs?: string; // per-pair mapping text (optional)
  // Yandex Translate settings
  yandexApiKey?: string;
  yandexFolderId?: string;
  translationFields: string[]; // List of field editor types that can be translated
  translateWholeRecord: boolean; // Whether to allow entire record translation
  translateBulkRecords: boolean; // Whether to allow bulk records translation in tabular view
  prompt: string; // The prompt template used by the translation logic
  modelsToBeExcludedFromThisPlugin: string[]; // List of model API keys to exclude from translation
  rolesToBeExcludedFromThisPlugin: string[]; // List of role IDs to exclude from translation
  apiKeysToBeExcludedFromThisPlugin: string[]; // List of API keys to exclude from translation
  enableDebugging: boolean; // Whether to enable detailed console logging for debugging
};

/**
 * Valid vendor identifiers for the plugin.
 */
const VALID_VENDORS = [
  'openai',
  'google',
  'anthropic',
  'deepl',
  'yandex',
] as const;

/**
 * Type guard to validate plugin parameters at runtime.
 * Ensures the parameters object conforms to ctxParamsType shape.
 *
 * This should be used when extracting plugin parameters from the SDK context
 * to ensure type safety without using unsafe casts.
 *
 * @param obj - Unknown object to validate
 * @returns True if obj conforms to ctxParamsType
 */
export function isValidCtxParams(obj: unknown): obj is ctxParamsType {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;

  // Required string fields
  if (typeof p.gptModel !== 'string') return false;
  if (typeof p.apiKey !== 'string') return false;
  if (typeof p.prompt !== 'string') return false;

  // Required boolean fields
  if (typeof p.translateWholeRecord !== 'boolean') return false;
  if (typeof p.enableDebugging !== 'boolean') return false;

  // Required array fields
  if (!Array.isArray(p.translationFields)) return false;
  if (!Array.isArray(p.modelsToBeExcludedFromThisPlugin)) return false;
  if (!Array.isArray(p.rolesToBeExcludedFromThisPlugin)) return false;
  if (!Array.isArray(p.apiKeysToBeExcludedFromThisPlugin)) return false;

  // Vendor must be valid if present
  if (
    p.vendor !== undefined &&
    !VALID_VENDORS.includes(p.vendor as (typeof VALID_VENDORS)[number])
  ) {
    return false;
  }

  return true;
}
