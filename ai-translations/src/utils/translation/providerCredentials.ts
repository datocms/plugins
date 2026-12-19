/**
 * providerCredentials.ts
 * Vendor credential checks, free of the provider SDKs so that the plugin
 * entry can call them without loading OpenAI, Gemini and the others.
 */

import type { ctxParamsType } from '../../entrypoints/Config/ctxParams';
import type { VendorId } from './types';

/**
 * Credential extraction result for each vendor type.
 */
export type VendorCredentials =
  | { vendor: 'openai'; apiKey: string; model: string }
  | { vendor: 'google'; apiKey: string; model: string }
  | { vendor: 'anthropic'; apiKey: string; model: string }
  | { vendor: 'deepl'; apiKey: string; baseUrl: string }
  | { vendor: 'yandex'; apiKey: string; folderId?: string };

/**
 * Resolves the DeepL base URL from plugin configuration.
 * Honors explicit endpoint settings; falls back to toggle or key suffix heuristics.
 *
 * @param apiKey - The DeepL API key (used to detect free keys via the :fx suffix).
 * @param deeplUseFree - Whether the "Use Free endpoint" toggle is enabled.
 * @param deeplEndpoint - Explicit endpoint setting ('free', 'pro', or 'auto').
 * @returns The resolved base URL for the DeepL API.
 */
function resolveDeepLBaseUrl(
  apiKey: string,
  deeplUseFree: boolean,
  deeplEndpoint: string,
): string {
  if (deeplEndpoint === 'free') return 'https://api-free.deepl.com';
  if (deeplEndpoint === 'pro') return 'https://api.deepl.com';
  // Auto-detect: trust the toggle first, then fall back to key suffix heuristic
  const isFreeByHeuristic = deeplUseFree || /:fx\b/i.test(apiKey);
  return isFreeByHeuristic
    ? 'https://api-free.deepl.com'
    : 'https://api.deepl.com';
}

/**
 * Extracts credentials for the Google/Gemini vendor.
 *
 * @param pluginParams - Plugin configuration.
 * @returns Credentials or null if incomplete.
 */
function extractGoogleCredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const apiKey = pluginParams.googleApiKey ?? '';
  const model = pluginParams.geminiModel ?? '';
  if (apiKey && model) {
    return { vendor: 'google', apiKey, model };
  }
  return null;
}

/**
 * Extracts credentials for the Anthropic vendor.
 *
 * @param pluginParams - Plugin configuration.
 * @returns Credentials or null if incomplete.
 */
function extractAnthropicCredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const apiKey = pluginParams.anthropicApiKey ?? '';
  const model = pluginParams.anthropicModel ?? '';
  if (apiKey && model) {
    return { vendor: 'anthropic', apiKey, model };
  }
  return null;
}

/**
 * Extracts credentials for the DeepL vendor.
 *
 * @param pluginParams - Plugin configuration.
 * @returns Credentials or null if incomplete.
 */
function extractDeepLCredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const apiKey = pluginParams.deeplApiKey ?? '';
  if (!apiKey) return null;

  const useFreeToggle = pluginParams.deeplUseFree === true;
  const endpointSetting = pluginParams.deeplEndpoint ?? 'auto';
  const baseUrl = resolveDeepLBaseUrl(apiKey, useFreeToggle, endpointSetting);
  return { vendor: 'deepl', apiKey, baseUrl };
}

/**
 * Extracts credentials for Yandex Translate.
 * The Folder ID is optional because service-account API keys can infer their
 * home folder in some Yandex Cloud configurations.
 *
 * @param pluginParams - Plugin configuration.
 * @returns Credentials or null when the API key is missing.
 */
function extractYandexCredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const apiKey = pluginParams.yandexApiKey?.trim() ?? '';
  if (!apiKey) return null;

  const folderId = pluginParams.yandexFolderId?.trim() || undefined;
  return { vendor: 'yandex', apiKey, folderId };
}

/**
 * Extracts credentials for the OpenAI vendor.
 *
 * @param pluginParams - Plugin configuration.
 * @returns Credentials or null if incomplete.
 */
function extractOpenAICredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const apiKey = pluginParams.apiKey ?? '';
  const model = pluginParams.gptModel ?? '';
  if (apiKey && model && model !== 'None') {
    return { vendor: 'openai', apiKey, model };
  }
  return null;
}

/**
 * Extracts and validates credentials for the selected vendor.
 * DRY: Single source of truth for credential validation logic.
 *
 * @param pluginParams - Configuration captured from the settings screen.
 * @returns Validated credentials or null if incomplete.
 */
export function extractVendorCredentials(
  pluginParams: ctxParamsType,
): VendorCredentials | null {
  const vendor = (pluginParams.vendor ?? 'openai') as VendorId;

  switch (vendor) {
    case 'google':
      return extractGoogleCredentials(pluginParams);
    case 'anthropic':
      return extractAnthropicCredentials(pluginParams);
    case 'deepl':
      return extractDeepLCredentials(pluginParams);
    case 'yandex':
      return extractYandexCredentials(pluginParams);
    case 'openai':
      return extractOpenAICredentials(pluginParams);
    default:
      return null;
  }
}

/**
 * Checks if credentials are properly configured for the selected vendor.
 * Used to determine if the plugin is ready to perform translations.
 *
 * @param pluginParams - Configuration captured from the settings screen.
 * @returns True if the selected vendor has valid credentials configured.
 */
export function isProviderConfigured(pluginParams: ctxParamsType): boolean {
  return extractVendorCredentials(pluginParams) !== null;
}
