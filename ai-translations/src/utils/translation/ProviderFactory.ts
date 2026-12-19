import type { ctxParamsType } from '../../entrypoints/Config/ConfigScreen';
import {
  extractVendorCredentials,
  isProviderConfigured as hasProviderCredentials,
} from './providerCredentials';
import AnthropicProvider from './providers/AnthropicProvider';
import DeepLProvider from './providers/DeepLProvider';
import GeminiProvider from './providers/GeminiProvider';
import OpenAIProvider from './providers/OpenAIProvider';
import YandexProvider from './providers/YandexProvider';
import type { TranslationProvider, VendorId } from './types';
import { ProviderConfigurationError } from './types';

// Exact credential identity avoids selecting another client's credentials when
// two API keys share a prefix/suffix. Keys already live in client memory; none
// are logged or persisted, and the bounded cache limits retained identities.
function safeCacheKey(apiKey: string): string {
  return apiKey;
}

// Simple memoization by key to avoid recreating clients excessively
const cache = new Map<string, TranslationProvider>();

/**
 * Gets a human-readable description of what's missing for a vendor.
 *
 * @param vendor - The vendor to describe.
 * @returns Description of required credentials.
 */
function getMissingCredentialsMessage(vendor: VendorId): string {
  switch (vendor) {
    case 'google':
      return 'Google API key and Gemini model must be configured in settings.';
    case 'anthropic':
      return 'Anthropic API key and Claude model must be configured in settings.';
    case 'deepl':
      return 'DeepL API key must be configured in settings.';
    case 'yandex':
      return 'Yandex Translate API key must be configured in settings.';
    case 'openai':
      return 'OpenAI API key and model must be configured in settings.';
    default:
      return 'A supported translation provider must be selected in settings.';
  }
}

/**
 * Returns a memoized translation provider instance based on the plugin
 * configuration. Supports OpenAI (default), Google/Gemini, Anthropic/Claude
 * DeepL (array translation), and Yandex Translate (native array translation)
 * with provider-specific endpoint and credential handling.
 *
 * @param pluginParams - Configuration captured from the settings screen.
 * @returns A provider implementing the `TranslationProvider` interface.
 * @throws ProviderConfigurationError if the selected vendor is not properly configured.
 */
export function getProvider(pluginParams: ctxParamsType): TranslationProvider {
  const vendor = (pluginParams.vendor ?? 'openai') as VendorId;
  const credentials = extractVendorCredentials(pluginParams);

  if (!credentials) {
    throw new ProviderConfigurationError(
      vendor,
      getMissingCredentialsMessage(vendor),
    );
  }

  // Build cache key and check for existing provider
  let cacheKey: string;
  switch (credentials.vendor) {
    case 'google':
      cacheKey = `google:${safeCacheKey(credentials.apiKey)}:${credentials.model}`;
      break;
    case 'anthropic':
      cacheKey = `anthropic:${safeCacheKey(credentials.apiKey)}:${credentials.model}`;
      break;
    case 'deepl':
      cacheKey = `deepl:${safeCacheKey(credentials.apiKey)}:${credentials.baseUrl}`;
      break;
    case 'yandex':
      cacheKey = `yandex:${safeCacheKey(credentials.apiKey)}:${credentials.folderId ?? ''}`;
      break;
    case 'openai':
      cacheKey = `openai:${safeCacheKey(credentials.apiKey)}:${credentials.model}`;
      break;
  }

  const cached = cache.get(cacheKey);
  if (cached) return cached;

  // Create new provider instance
  let provider: TranslationProvider;
  switch (credentials.vendor) {
    case 'google':
      provider = new GeminiProvider({
        apiKey: credentials.apiKey,
        model: credentials.model,
      });
      break;
    case 'anthropic':
      provider = new AnthropicProvider({
        apiKey: credentials.apiKey,
        model: credentials.model,
      });
      break;
    case 'deepl':
      provider = new DeepLProvider({
        apiKey: credentials.apiKey,
        baseUrl: credentials.baseUrl,
      });
      break;
    case 'yandex':
      provider = new YandexProvider({
        apiKey: credentials.apiKey,
        folderId: credentials.folderId,
      });
      break;
    case 'openai':
      provider = new OpenAIProvider({
        apiKey: credentials.apiKey,
        model: credentials.model,
      });
      break;
  }

  if (cache.size >= 16) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(cacheKey, provider);
  return provider;
}

/**
 * Whether the selected vendor has credentials configured. The check lives in
 * its own module, free of the provider SDKs, so the plugin's hidden frame can
 * run it without loading them.
 *
 * @param pluginParams - Configuration captured from the settings screen.
 * @returns True if the selected vendor has valid credentials configured.
 */
export function isProviderConfigured(pluginParams: ctxParamsType): boolean {
  return hasProviderCredentials(pluginParams);
}
