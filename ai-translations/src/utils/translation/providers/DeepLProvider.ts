import { formatLocaleWithCode } from '../../localeLabels';
import { isStyleNotFound, STYLE_ERROR_LEAD } from '../DeepLStyles';
import {
  ProviderRequestControl,
  retryAfterMs,
} from '../ProviderRequestControl';
import { withTimeout } from '../providerUtils';
import type {
  BatchTranslationOptions,
  StreamOptions,
  TranslationProvider,
  VendorId,
} from '../types';
import { ProviderError } from '../types';

/**
 * Type definition for a single translation in the DeepL API response.
 * This provides proper typing instead of using `any` when parsing responses.
 */
interface DeepLTranslation {
  /** The translated text */
  text: string;
  /** The detected source language (if not explicitly provided) */
  detected_source_language?: string;
}

/**
 * Type definition for the DeepL API response body.
 */
interface DeepLResponse {
  translations: DeepLTranslation[];
}

/** One language pair of a glossary. */
interface GlossaryDictionary {
  source_lang: string;
  target_lang: string;
}

/**
 * Glossary info returned by DeepL's v3 glossary API: one dictionary per
 * language pair. The v3 endpoints read every glossary, the single-pair ones
 * made through v2 included, while the v2 endpoints reject a glossary with
 * more than one pair.
 */
interface GlossaryInfo {
  glossary_id: string;
  dictionaries: GlossaryDictionary[];
}

/** DatoCMS CORS proxy URL for making browser requests to third-party APIs */
const CORS_PROXY_URL = 'https://cors-proxy.datocms.com';

/**
 * Maximum number of text segments per DeepL API request.
 * DeepL's API accepts up to 50 segments, but we use 45 to stay safely within limits
 * and account for potential metadata overhead.
 */
const DEEPL_BATCH_SIZE = 45;
const DEEPL_MAX_BODY_BYTES = 128 * 1024;

/**
 * Type guard for the DeepL `/v3/glossaries/{id}` success response shape.
 * Checks the fields we actually rely on downstream so callers can use the
 * narrowed value without further casts.
 */
function isGlossaryInfo(value: unknown): value is GlossaryInfo {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.glossary_id === 'string' &&
    Array.isArray(record.dictionaries) &&
    record.dictionaries.every((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return false;
      const dictionary = entry as Record<string, unknown>;
      return (
        typeof dictionary.source_lang === 'string' &&
        typeof dictionary.target_lang === 'string'
      );
    })
  );
}

/**
 * Extracts a lowercased `message` field from a parsed JSON response, or
 * returns an empty string if the response doesn't carry one. Used for
 * substring-matching against DeepL error messages without trusting the
 * exact wording.
 */
function extractErrorMessage(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  return typeof record.message === 'string' ? record.message.toLowerCase() : '';
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * DeepL API provider with native array translation support. Uses fetch
 * directly via the DatoCMS CORS proxy to handle browser CORS restrictions.
 *
 * Implements the optional `translateArray()` method from TranslationProvider
 * interface, enabling efficient batch translation via DeepL's native API.
 */
export default class DeepLProvider implements TranslationProvider {
  public readonly vendor: VendorId = 'deepl';
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly requests = new ProviderRequestControl('deepl');
  // Glossary caches are scoped to the provider instance (not module-level) so
  // their lifetime is tied to credential identity. The ProviderFactory keys
  // instances by API key + base URL, so changing credentials yields a fresh
  // provider with empty caches — preventing stale "invalid" entries from
  // persisting across credential changes.
  private readonly glossaryInfoCache = new Map<string, GlossaryInfo | null>();
  private readonly invalidGlossaryIds = new Set<string>();

  /**
   * Creates a DeepL provider bound to a base endpoint.
   *
   * @param cfg - API key and optional base URL.
   */
  constructor(cfg: { apiKey: string; baseUrl?: string }) {
    this.apiKey = cfg.apiKey;
    this.baseUrl = cfg.baseUrl || 'https://api.deepl.com';
  }

  /**
   * Fetches glossary info from DeepL API with caching.
   * Returns null if the glossary doesn't exist or fetch fails.
   *
   * @param glossaryId - The glossary ID to fetch info for.
   * @returns Glossary info or null if not found/error.
   */
  private async fetchGlossaryInfo(
    glossaryId: string,
    options: BatchTranslationOptions,
  ): Promise<GlossaryInfo | null> {
    // Check cache first
    if (this.glossaryInfoCache.has(glossaryId)) {
      return this.glossaryInfoCache.get(glossaryId) ?? null;
    }

    return this.requests.run(
      () =>
        withTimeout(options, async (signal) => {
          const deeplApiUrl = `${this.baseUrl.replace(/\/$/, '')}/v3/glossaries/${encodeURIComponent(glossaryId)}`;
          const url = `${CORS_PROXY_URL}/?url=${encodeURIComponent(deeplApiUrl)}`;

          const res = await fetch(url, {
            method: 'GET',
            headers: {
              Authorization: `DeepL-Auth-Key ${this.apiKey}`,
            },
            signal,
          });

          if (!res.ok) {
            if (res.status === 404) {
              this.glossaryInfoCache.set(glossaryId, null);
              return null;
            }
            await this.throwDeepLError(res);
          }

          const json: unknown = await res.json();

          // The CORS proxy may relay DeepL errors with HTTP 200, so we can't
          // trust res.ok alone — inspect the body. Match on stable substrings
          // ("invalid" + "glossary") rather than the full error string, so DeepL
          // rewording (e.g. "Invalid glossary ID", "glossary id is invalid")
          // still gets classified correctly. Requiring both keywords keeps the
          // match tightly scoped and avoids false positives from unrelated
          // errors that happen to contain "invalid".
          const errorMessage = extractErrorMessage(json);
          if (
            errorMessage.includes('invalid') &&
            errorMessage.includes('glossary')
          ) {
            this.invalidGlossaryIds.add(glossaryId);
            this.glossaryInfoCache.set(glossaryId, null);
            return null;
          }

          // If the response isn't a known error but also doesn't look like a
          // valid glossary object, treat it as a transient/unknown failure.
          if (!isGlossaryInfo(json)) {
            throw new ProviderError(
              'DeepL returned invalid glossary metadata.',
              502,
              'deepl',
            );
          }

          this.glossaryInfoCache.set(glossaryId, json);
          return json;
        }),
      options.abortSignal,
    );
  }

  /**
   * Checks if a glossary has a dictionary for the given language pair. A
   * glossary holds one dictionary per source→target pair, and DeepL applies
   * the one that matches the request.
   *
   * @param glossaryId - The glossary ID to check.
   * @param sourceLang - The source language code (e.g., "EN").
   * @param targetLang - The target language code (e.g., "IT").
   * @returns True if the glossary supports this pair, false otherwise.
   */
  private async isGlossaryValidForPair(
    glossaryId: string,
    sourceLang: string | undefined,
    targetLang: string,
    options: BatchTranslationOptions,
  ): Promise<boolean> {
    const info = await this.fetchGlossaryInfo(glossaryId, options);
    if (!info) return false;

    // Normalize language codes to uppercase for comparison
    // DeepL uses base language codes without regional variants for glossaries
    const normalizeCode = (code: string) => code.toUpperCase().split('-')[0];

    const requestTarget = normalizeCode(targetLang);
    const requestSource = sourceLang ? normalizeCode(sourceLang) : undefined;

    // The target must match; so must the source when the request sets one
    // (without it, DeepL detects the source and picks the dictionary itself).
    return info.dictionaries.some(
      (dictionary) =>
        normalizeCode(dictionary.target_lang) === requestTarget &&
        (!requestSource ||
          normalizeCode(dictionary.source_lang) === requestSource),
    );
  }

  /**
   * Emits a single completion to satisfy the streaming interface.
   *
   * @param prompt - Prompt text to translate.
   * @param options - Optional abort signal (unused).
   */
  async *streamText(
    prompt: string,
    options?: StreamOptions,
  ): AsyncIterable<string> {
    const txt = await this.completeText(prompt, options);
    if (txt) yield txt;
  }

  /**
   * Fallback single-string translation implemented in terms of the array API.
   *
   * @param prompt - Text to translate.
   * @param _options - Optional abort signal (unused).
   * @returns Translated text in English.
   */
  async completeText(prompt: string, options?: StreamOptions): Promise<string> {
    // Fallback single-string translation via DeepL
    const arr = await this.translateArray([prompt], {
      targetLang: 'EN',
      debug: options?.debug,
      abortSignal: options?.abortSignal,
      timeoutMs: options?.timeoutMs,
    });
    return arr[0] || '';
  }

  /**
   * Translates an array of segments using the DeepL JSON API via the DatoCMS CORS proxy.
   * Implements the optional translateArray method from TranslationProvider interface.
   *
   * @param segments - String segments to translate.
   * @param opts - Translation options including languages and HTML handling.
   * @returns Translated segments in order.
   */
  async translateArray(
    segments: string[],
    opts: BatchTranslationOptions,
  ): Promise<string[]> {
    if (!segments.length) return segments;
    opts.abortSignal?.throwIfAborted();
    // Validate all byte limits before a billable batch or glossary lookup.
    const batches = this.buildBatches(segments, opts);

    // Validate glossary before using it - if the glossary doesn't support this
    // language pair, we skip it entirely to avoid silent failures where DeepL
    // returns the original text untranslated.
    let validatedGlossaryId = opts.glossaryId;
    if (validatedGlossaryId) {
      const isValid = await this.isGlossaryValidForPair(
        validatedGlossaryId,
        opts.sourceLang,
        opts.targetLang,
        opts,
      );
      if (!isValid) {
        // If DeepL explicitly rejected this glossary ID, surface a clear error
        // so the user knows to fix their plugin settings.
        if (this.invalidGlossaryIds.has(validatedGlossaryId)) {
          // Prefer the original DatoCMS locale codes for a user-friendly message
          const src = opts.originalSourceLocale ?? opts.sourceLang;
          const tgt = opts.originalTargetLocale ?? opts.targetLang;
          const pair = src ? `"${src}" to "${tgt}"` : `"${tgt}"`;
          throw new ProviderError(
            `Glossary ID "${validatedGlossaryId}" is invalid for the language pair ${pair}. Please check the glossary ID in your DeepL plugin settings.`,
            400,
            'deepl',
          );
        }
        // Glossary doesn't support this language pair - skip it
        validatedGlossaryId = undefined;
      }
    }

    // Construct the DeepL API URL and route through the DatoCMS CORS proxy
    const deeplApiUrl = `${this.baseUrl.replace(/\/$/, '')}/v2/translate`;
    const url = `${CORS_PROXY_URL}/?url=${encodeURIComponent(deeplApiUrl)}`;

    const out: string[] = new Array(segments.length);
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      Authorization: `DeepL-Auth-Key ${this.apiKey}`,
    };

    /**
     * Translates a single batch (slice) of segments and writes results into `out`.
     * Extracted to avoid await-in-loop lint errors in the batch iteration.
     */
    const translateBatch = async (
      batchStartIndex: number,
      slice: string[],
    ): Promise<void> => {
      opts.abortSignal?.throwIfAborted();
      await this.requests.run(
        () =>
          withTimeout(opts, (signal) =>
            this.executeBatchRequest(
              slice,
              batchStartIndex,
              out,
              opts,
              validatedGlossaryId,
              url,
              headers,
              signal,
            ),
          ),
        opts.abortSignal,
      );
    };

    for (const batch of batches) {
      // biome-ignore lint/performance/noAwaitInLoops: Batch requests share provider limits and run incrementally.
      await translateBatch(batch.start, batch.texts);
    }

    return out;
  }

  private buildBatches(
    segments: string[],
    opts: BatchTranslationOptions,
  ): { start: number; texts: string[] }[] {
    const encoder = new TextEncoder();
    const overhead = encoder.encode(
      JSON.stringify(
        this.buildDeepLRequestBody(
          [],
          opts,
          opts.glossaryId,
          !!opts.glossaryId,
        ),
      ),
    ).length;
    const batches: { start: number; texts: string[] }[] = [];
    let texts: string[] = [];
    let bytes = overhead;
    let start = 0;
    for (let index = 0; index < segments.length; index += 1) {
      const segmentBytes = encoder.encode(
        JSON.stringify(segments[index]),
      ).length;
      if (overhead + segmentBytes > DEEPL_MAX_BODY_BYTES) {
        throw new ProviderError(
          `DeepL request exceeds 128 KiB at segment ${index + 1}. No content was sent for translation.`,
          413,
          'deepl',
        );
      }
      if (
        texts.length &&
        (texts.length === DEEPL_BATCH_SIZE ||
          bytes + 1 + segmentBytes > DEEPL_MAX_BODY_BYTES)
      ) {
        batches.push({ start, texts });
        texts = [];
        bytes = overhead;
        start = index;
      }
      bytes += segmentBytes + (texts.length ? 1 : 0);
      texts.push(segments[index]);
    }
    if (texts.length) batches.push({ start, texts });
    return batches;
  }

  /**
   * Builds the request body for a DeepL translation batch.
   *
   * @param slice - The text segments to translate.
   * @param opts - Translation options (language codes, formality, tags, etc.)
   * @param glossaryId - Optional glossary ID to inject when present.
   * @param injectGlossary - Whether to include the glossary ID in this request.
   * @returns The request body object ready for JSON serialization.
   */
  private buildDeepLRequestBody(
    slice: string[],
    opts: BatchTranslationOptions,
    glossaryId: string | undefined,
    injectGlossary: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      text: slice,
      target_lang: opts.targetLang,
    };
    if (opts.sourceLang) body.source_lang = opts.sourceLang;
    if (opts.isHTML) body.tag_handling = 'html';
    if (opts.formality && opts.formality !== 'default')
      body.formality = opts.formality;
    body.preserve_formatting = opts.preserveFormatting !== false;
    if (opts.ignoreTags?.length) body.ignore_tags = opts.ignoreTags;
    if (opts.nonSplittingTags?.length)
      body.non_splitting_tags = opts.nonSplittingTags;
    if (opts.splittingTags?.length) body.splitting_tags = opts.splittingTags;
    if (injectGlossary && glossaryId) body.glossary_id = glossaryId;
    if (opts.styleId) body.style_id = opts.styleId;
    return body;
  }

  /**
   * Extracts a human-readable error message from a raw DeepL API error response.
   *
   * @param raw - The parsed JSON error object from the API.
   * @param fallback - Fallback message to use when extraction fails.
   * @returns Resolved error message string.
   */
  private extractDeepLErrorMessage(
    raw: Record<string, unknown>,
    fallback: string,
  ): string {
    const rawMsg = raw?.message;
    const rawErrMsg =
      raw?.error &&
      typeof raw.error === 'object' &&
      (raw.error as Record<string, unknown>).message;
    return (
      (typeof rawMsg === 'string' && rawMsg) ||
      (typeof rawErrMsg === 'string' && rawErrMsg) ||
      fallback
    );
  }

  /**
   * Builds a user-friendly "wrong endpoint" error message based on API key and base URL.
   *
   * @param rawMessage - The original error message from DeepL.
   * @returns Enhanced error message with a targeted configuration hint.
   */
  private buildWrongEndpointMessage(_rawMessage: string): string {
    const isFreeKey = /:fx\b/i.test(this.apiKey);
    const usingPro = /api\.deepl\.com/i.test(this.baseUrl);
    const usingFreeEndpoint = /api-free\.deepl\.com/i.test(this.baseUrl);
    let hint: string;
    if (isFreeKey && usingPro) {
      hint =
        'Your key looks like a Free key (:fx), but the Pro endpoint is configured. In Settings → DeepL, enable "Use DeepL Free endpoint (api-free.deepl.com)".';
    } else if (!isFreeKey && usingFreeEndpoint) {
      hint =
        'A Pro key is being used with the Free endpoint. In Settings → DeepL, disable "Use DeepL Free endpoint" to use api.deepl.com.';
    } else {
      hint =
        'Ensure the endpoint matches your plan: api-free.deepl.com for Free (:fx) keys; api.deepl.com for Pro.';
    }
    return `DeepL: wrong endpoint for your API key. ${hint}`;
  }

  /**
   * Checks if a failed DeepL response is due to a glossary language mismatch.
   *
   * @param msg - The error message from DeepL.
   * @param status - The HTTP status code.
   * @param glossaryId - The glossary ID that was used in the request.
   * @returns True if the failure appears to be a glossary mismatch.
   */
  private isGlossaryMismatchError(
    msg: string,
    status: number,
    glossaryId: string | undefined,
  ): boolean {
    if (!glossaryId) return false;
    if (status < 400 || status >= 500) return false;
    return (
      /glossary/i.test(msg) && /(language|pair|match|not found)/i.test(msg)
    );
  }

  /**
   * Parses error details from a non-OK DeepL response and throws a ProviderError.
   * Adds an extra hint for wrong-endpoint errors.
   *
   * @param res - The failed fetch Response.
   * @returns Never — always throws.
   */
  private async readJsonBody(res: Response): Promise<unknown> {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  private async throwDeepLError(
    res: Response,
    raw?: Record<string, unknown> | null,
  ): Promise<never> {
    let msg = res.statusText;
    if (raw) {
      msg = this.extractDeepLErrorMessage(raw, msg);
    } else if (raw === undefined) {
      try {
        const err: Record<string, unknown> = await res.json();
        msg = this.extractDeepLErrorMessage(err, msg);
      } catch {
        /* JSON parse failed, use statusText */
      }
    }
    if (/wrong endpoint/i.test(msg)) {
      msg = this.buildWrongEndpointMessage(msg);
    }
    throw new ProviderError(msg, res.status, 'deepl', {
      retryAfterMs: retryAfterMs(res.headers),
    });
  }

  /**
   * Throws a clear error when DeepL rejects the style rules: they were
   * deleted, or are for another variant. Translating again without them, as
   * with a glossary, would drop the customer's rules in silence.
   *
   * @param raw - The error body of DeepL, if it is an object.
   * @param opts - The options of the failed request.
   */
  private checkStyleError(
    raw: Record<string, unknown> | null,
    opts: BatchTranslationOptions,
  ): void {
    if (!opts.styleId || !raw) return;
    if (!isStyleNotFound(this.extractDeepLErrorMessage(raw, ''))) return;
    throw new ProviderError(
      `${STYLE_ERROR_LEAD} ${formatLocaleWithCode(opts.originalTargetLocale ?? opts.targetLang)} were deleted, or are for another language. Pick others in the plugin settings.`,
      400,
      'deepl',
    );
  }

  /**
   * Executes a single batch fetch request against the DeepL API, retrying without
   * the glossary when a glossary-mismatch error is detected, then writes results
   * into the shared output array.
   *
   * @param slice - Segment strings for this batch.
   * @param batchStartIndex - Index into `out` where results should be written.
   * @param out - Shared output array to write translated strings into.
   * @param opts - Translation options (language codes, formality, tags, etc.)
   * @param glossaryId - Optional glossary ID (may be retried without it on mismatch).
   * @param url - Full proxied DeepL endpoint URL.
   * @param headers - Request headers (auth + content-type).
   * @param signal - AbortSignal for timeout cancellation.
   */
  private async executeBatchRequest(
    slice: string[],
    batchStartIndex: number,
    out: string[],
    opts: BatchTranslationOptions,
    glossaryId: string | undefined,
    url: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<void> {
    const requestBody = this.buildDeepLRequestBody(
      slice,
      opts,
      glossaryId,
      !!glossaryId,
    );
    opts.debug?.request?.('Provider request', {
      provider: this.vendor,
      operation: 'translateArray',
      url,
      batchStartIndex,
      body: requestBody,
      options: {
        timeoutMs: opts.timeoutMs,
        originalSourceLocale: opts.originalSourceLocale,
        originalTargetLocale: opts.originalTargetLocale,
      },
    });
    let res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal,
    });
    let latestErrorRaw: unknown;
    let hasLatestErrorRaw = false;

    // On first failure, attempt glossary-mismatch recovery
    if (!res.ok) {
      let msg = res.statusText;
      const raw = await this.readJsonBody(res);
      latestErrorRaw = raw;
      hasLatestErrorRaw = true;
      opts.debug?.response?.('Provider error response', {
        provider: this.vendor,
        operation: 'translateArray',
        status: res.status,
        statusText: res.statusText,
        batchStartIndex,
        response: raw,
      });
      const rawRecord = toRecord(raw);
      if (rawRecord) {
        msg = this.extractDeepLErrorMessage(rawRecord, msg);
      }

      if (this.isGlossaryMismatchError(msg, res.status, glossaryId)) {
        // Retry without the glossary to recover from language-pair mismatch
        const retryBody = this.buildDeepLRequestBody(
          slice,
          opts,
          glossaryId,
          false,
        );
        opts.debug?.request?.('Provider retry request', {
          provider: this.vendor,
          operation: 'translateArray',
          url,
          batchStartIndex,
          body: retryBody,
        });
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(retryBody),
          signal,
        });
        latestErrorRaw = undefined;
        hasLatestErrorRaw = false;
      }
    }

    if (!res.ok) {
      const raw = hasLatestErrorRaw
        ? latestErrorRaw
        : await this.readJsonBody(res);
      if (!hasLatestErrorRaw) {
        opts.debug?.response?.('Provider error response', {
          provider: this.vendor,
          operation: 'translateArray',
          status: res.status,
          statusText: res.statusText,
          batchStartIndex,
          response: raw,
        });
      }
      this.checkStyleError(toRecord(raw), opts);
      await this.throwDeepLError(res, toRecord(raw));
    }

    const rawData = await this.readJsonBody(res);
    opts.debug?.response?.('Provider response', {
      provider: this.vendor,
      operation: 'translateArray',
      status: res.status,
      batchStartIndex,
      response: rawData,
    });
    // The proxy can relay an error with HTTP 200
    this.checkStyleError(toRecord(rawData), opts);
    const data = rawData as DeepLResponse;
    if (
      !Array.isArray(data?.translations) ||
      data.translations.length !== slice.length ||
      data.translations.some((t) => typeof t?.text !== 'string')
    ) {
      throw new ProviderError(
        'DeepL returned an incomplete or invalid translation response. No content was saved.',
        502,
        'deepl',
      );
    }
    const translations = data.translations.map((t) => t.text);
    for (let j = 0; j < slice.length; j++) {
      out[batchStartIndex + j] = translations[j] ?? slice[j];
    }
  }
}
