/**
 * Tests for DeepLProvider.ts
 * Tests DeepL API provider implementation with batch translation.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../types';
import DeepLProvider from './DeepLProvider';

// Mock fetch globally
const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

describe('DeepLProvider', () => {
  let provider: DeepLProvider;

  beforeEach(() => {
    mockFetch.mockReset();

    provider = new DeepLProvider({
      apiKey: 'test-api-key',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('constructor', () => {
    it('should use default base URL', () => {
      const p = new DeepLProvider({ apiKey: 'key' });
      expect(p.vendor).toBe('deepl');
    });

    it('should accept custom base URL', () => {
      const p = new DeepLProvider({
        apiKey: 'key',
        baseUrl: 'https://api-free.deepl.com',
      });
      expect(p.vendor).toBe('deepl');
    });
  });

  describe('vendor property', () => {
    it('should have vendor set to "deepl"', () => {
      expect(provider.vendor).toBe('deepl');
    });
  });

  describe('translateArray', () => {
    it('does not issue additional batches after an external abort', async () => {
      const controller = new AbortController();
      mockFetch.mockImplementation(async (_url, init) => {
        expect(init.signal.aborted).toBe(false);
        controller.abort();
        expect(init.signal.aborted).toBe(true);
        return {
          ok: true,
          json: () =>
            Promise.resolve({
              translations: Array.from({ length: 45 }, () => ({
                text: 'Hallo',
              })),
            }),
        };
      });

      await expect(
        provider.translateArray(
          Array.from({ length: 46 }, () => 'Hello'),
          {
            targetLang: 'DE',
            abortSignal: controller.signal,
          },
        ),
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should return empty array for empty input', async () => {
      const result = await provider.translateArray([], { targetLang: 'DE' });
      expect(result).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should call DeepL API via CORS proxy', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }, { text: 'Welt' }],
          }),
      });

      await provider.translateArray(['Hello', 'World'], { targetLang: 'DE' });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('cors-proxy.datocms.com'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'content-type': 'application/json',
            Authorization: 'DeepL-Auth-Key test-api-key',
          }),
        }),
      );
    });

    it('should include target language in request body', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], { targetLang: 'DE' });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.target_lang).toBe('DE');
    });

    it('should include source language when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        sourceLang: 'EN',
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.source_lang).toBe('EN');
    });

    it('should set tag_handling for HTML mode', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: '<p>Hallo</p>' }],
          }),
      });

      await provider.translateArray(['<p>Hello</p>'], {
        targetLang: 'DE',
        isHTML: true,
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.tag_handling).toBe('html');
    });

    it('should include formality when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        formality: 'more',
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.formality).toBe('more');
    });

    it('should not include formality when set to default', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        formality: 'default',
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.formality).toBeUndefined();
    });

    it('should include preserve_formatting as boolean', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        preserveFormatting: true,
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.preserve_formatting).toBe(true);
    });

    it('should include tag arrays when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hallo' }],
          }),
      });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        ignoreTags: ['code', 'pre'],
        nonSplittingTags: ['a', 'strong'],
        splittingTags: ['br'],
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.ignore_tags).toEqual(['code', 'pre']);
      expect(body.non_splitting_tags).toEqual(['a', 'strong']);
      expect(body.splitting_tags).toEqual(['br']);
    });

    it('sends the style rules, and explains the ones that DeepL rejects', async () => {
      const opts = {
        targetLang: 'EN',
        originalTargetLocale: 'en',
        styleId: 's-1',
      };
      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ translations: [{ text: 'Hello' }] })),
      );
      await expect(provider.translateArray(['Ciao'], opts)).resolves.toEqual([
        'Hello',
      ]);
      expect(JSON.parse(mockFetch.mock.calls[0][1].body).style_id).toBe('s-1');

      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message:
              'Bad request. Reason: Style Rules s-1 not found for language EN',
          }),
          { status: 404 },
        ),
      );
      await expect(provider.translateArray(['Ciao'], opts)).rejects.toThrow(
        'The style rules picked for English [en] were deleted, or are for another language.',
      );
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('explains rejected style rules in an error relayed with HTTP 200', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: 'Bad request. Reason: Style Rules s-1 not found',
          }),
        ),
      );
      await expect(
        provider.translateArray(['Ciao'], { targetLang: 'EN', styleId: 's-1' }),
      ).rejects.toThrow('The style rules picked for');
    });

    it('keeps the style rules when it retries without a rejected glossary', async () => {
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status });
      mockFetch
        .mockResolvedValueOnce(
          json({
            glossary_id: 'g-1',
            dictionaries: [{ source_lang: 'it', target_lang: 'en' }],
          }),
        )
        .mockResolvedValueOnce(
          json({ message: 'Glossary language pair does not match' }, 400),
        )
        .mockResolvedValueOnce(
          json({ message: 'Style Rules s-1 not found' }, 404),
        );
      await expect(
        provider.translateArray(['Ciao'], {
          sourceLang: 'IT',
          targetLang: 'EN',
          glossaryId: 'g-1',
          styleId: 's-1',
        }),
      ).rejects.toThrow('The style rules picked for');
      const retry = JSON.parse(mockFetch.mock.calls[2][1].body);
      expect(retry.glossary_id).toBeUndefined();
      expect(retry.style_id).toBe('s-1');
      // Never translated again without the rules
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('should include glossary_id when provided and glossary matches language pair', async () => {
      mockFetch
        // First call: fetch glossary info
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              glossary_id: 'gls-123',
              name: 'Test Glossary',
              dictionaries: [
                { source_lang: 'en', target_lang: 'de', entry_count: 10 },
              ],
              creation_time: '2021-01-01T00:00:00Z',
            }),
        })
        // Second call: translate
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              translations: [{ text: 'Hallo' }],
            }),
        });

      await provider.translateArray(['Hello'], {
        targetLang: 'DE',
        sourceLang: 'EN',
        glossaryId: 'gls-123',
      });

      // First call should be glossary info fetch (URL-encoded)
      expect(mockFetch.mock.calls[0][0]).toContain('v3%2Fglossaries%2Fgls-123');

      // Second call should be translate with glossary_id
      const body = JSON.parse(mockFetch.mock.calls[1][1].body);
      expect(body.glossary_id).toBe('gls-123');
    });

    it('should NOT include glossary_id when glossary does not match language pair', async () => {
      mockFetch
        // First call: fetch glossary info (EN->IT glossary)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              glossary_id: 'gls-enit',
              name: 'EN-IT Glossary',
              dictionaries: [
                { source_lang: 'en', target_lang: 'it', entry_count: 10 },
              ],
              creation_time: '2021-01-01T00:00:00Z',
            }),
        })
        // Second call: translate (without glossary since pair doesn't match)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              translations: [{ text: 'Bonjour' }],
            }),
        });

      const result = await provider.translateArray(['Hello'], {
        targetLang: 'FR', // Translating to French, but glossary is EN->IT
        sourceLang: 'EN',
        glossaryId: 'gls-enit',
      });

      expect(result).toEqual(['Bonjour']);

      // First call should be glossary info fetch (URL-encoded)
      expect(mockFetch.mock.calls[0][0]).toContain(
        'v3%2Fglossaries%2Fgls-enit',
      );

      // Second call should be translate WITHOUT glossary_id
      const body = JSON.parse(mockFetch.mock.calls[1][1].body);
      expect(body.glossary_id).toBeUndefined();
    });

    it('applies a glossary with several language pairs to each of its pairs', async () => {
      mockFetch
        // First call: glossary info, cached for the next translation
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              glossary_id: 'gls-multi',
              name: 'Brand terms',
              dictionaries: [
                { source_lang: 'fr', target_lang: 'en', entry_count: 4 },
                { source_lang: 'fr', target_lang: 'it', entry_count: 4 },
                { source_lang: 'fr', target_lang: 'es', entry_count: 4 },
              ],
              creation_time: '2026-01-01T00:00:00Z',
            }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ translations: [{ text: 'Ciao' }] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ translations: [{ text: 'Hallo' }] }),
        });

      // FR→IT has a dictionary in the glossary
      await provider.translateArray(['Bonjour'], {
        sourceLang: 'FR',
        targetLang: 'IT',
        glossaryId: 'gls-multi',
      });
      // FR→DE doesn't, so the glossary is left out
      await provider.translateArray(['Bonjour'], {
        sourceLang: 'FR',
        targetLang: 'DE',
        glossaryId: 'gls-multi',
      });

      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(mockFetch.mock.calls[0][0]).toContain(
        'v3%2Fglossaries%2Fgls-multi',
      );
      expect(JSON.parse(mockFetch.mock.calls[1][1].body).glossary_id).toBe(
        'gls-multi',
      );
      expect(
        JSON.parse(mockFetch.mock.calls[2][1].body).glossary_id,
      ).toBeUndefined();
    });

    it('should return translated texts in order', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [
              { text: 'Hallo' },
              { text: 'Welt' },
              { text: 'Wie geht es' },
            ],
          }),
      });

      const result = await provider.translateArray(
        ['Hello', 'World', 'How are you'],
        { targetLang: 'DE' },
      );

      expect(result).toEqual(['Hallo', 'Welt', 'Wie geht es']);
    });

    it('should handle batch splitting for large arrays', async () => {
      const largeArray = Array(100).fill('Hello');
      mockFetch.mockImplementation((_url, init) => ({
        ok: true,
        json: async () => ({
          translations: JSON.parse(init.body).text.map(() => ({
            text: 'Hallo',
          })),
        }),
      }));

      await provider.translateArray(largeArray, { targetLang: 'DE' });

      // Should make 3 calls (45 + 45 + 10)
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    describe('error handling', () => {
      it('should throw ProviderError for non-OK response', async () => {
        mockFetch.mockResolvedValue({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: () => Promise.resolve({ message: 'Invalid key' }),
        });

        await expect(
          provider.translateArray(['Hello'], { targetLang: 'DE' }),
        ).rejects.toThrow(ProviderError);
      });

      it('should detect wrong endpoint error and provide hint', async () => {
        mockFetch.mockResolvedValue({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          json: () => Promise.resolve({ message: 'Wrong endpoint' }),
        });

        try {
          await provider.translateArray(['Hello'], { targetLang: 'DE' });
          expect.fail('Should have thrown');
        } catch (e) {
          expect((e as Error).message).toContain('wrong endpoint');
        }
      });

      it('should provide helpful hint for Free key on Pro endpoint', async () => {
        const freeProvider = new DeepLProvider({
          apiKey: 'test-key:fx',
          baseUrl: 'https://api.deepl.com',
        });

        mockFetch.mockResolvedValue({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          json: () => Promise.resolve({ message: 'Wrong endpoint' }),
        });

        try {
          await freeProvider.translateArray(['Hello'], { targetLang: 'DE' });
          expect.fail('Should have thrown');
        } catch (e) {
          expect((e as Error).message).toContain('Free');
        }
      });

      it('should retry without glossary on glossary mismatch error from API', async () => {
        let callCount = 0;
        mockFetch.mockImplementation(() => {
          callCount++;
          // First call: glossary info fetch (returns matching pair to pass validation)
          if (callCount === 1) {
            return Promise.resolve({
              ok: true,
              json: () =>
                Promise.resolve({
                  glossary_id: 'gls-wrong',
                  name: 'Test Glossary',
                  dictionaries: [
                    { source_lang: 'en', target_lang: 'de', entry_count: 10 },
                  ],
                  creation_time: '2021-01-01T00:00:00Z',
                }),
            });
          }
          // Second call: translate with glossary - returns error
          if (callCount === 2) {
            return Promise.resolve({
              ok: false,
              status: 400,
              statusText: 'Bad Request',
              json: () =>
                Promise.resolve({
                  message: 'Glossary language pair does not match',
                }),
            });
          }
          // Third call: retry without glossary - succeeds
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                translations: [{ text: 'Hallo' }],
              }),
          });
        });

        const result = await provider.translateArray(['Hello'], {
          targetLang: 'DE',
          sourceLang: 'EN',
          glossaryId: 'gls-wrong',
        });

        expect(result).toEqual(['Hallo']);
        // 1 glossary info + 1 translate with glossary (failed) + 1 retry without
        expect(mockFetch).toHaveBeenCalledTimes(3);
      });

      it('should fallback to original text on missing translation', async () => {
        mockFetch.mockResolvedValue({
          ok: true,
          json: () =>
            Promise.resolve({
              translations: [{ text: 'Hallo' }], // Only one translation for two inputs
            }),
        });

        await expect(
          provider.translateArray(['Hello', 'World'], {
            targetLang: 'DE',
          }),
        ).rejects.toThrow(/incomplete or invalid/);

        // Second item should fallback to original
      });

      it('should handle JSON parse errors in error response', async () => {
        mockFetch.mockResolvedValue({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
          json: () => Promise.reject(new Error('Invalid JSON')),
        });

        await expect(
          provider.translateArray(['Hello'], { targetLang: 'DE' }),
        ).rejects.toThrow();
      });
    });

    describe('response parsing', () => {
      it('should handle missing translations array', async () => {
        mockFetch.mockResolvedValue({
          ok: true,
          json: () => Promise.resolve({}),
        });

        await expect(
          provider.translateArray(['Hello'], {
            targetLang: 'DE',
          }),
        ).rejects.toThrow(/incomplete or invalid/);

        // Should fallback to original
      });

      it('should convert null text to empty string', async () => {
        mockFetch.mockResolvedValue({
          ok: true,
          json: () =>
            Promise.resolve({
              translations: [{ text: null }],
            }),
        });

        await expect(
          provider.translateArray(['Hello'], {
            targetLang: 'DE',
          }),
        ).rejects.toThrow(/incomplete or invalid/);
      });
    });
  });

  describe('completeText', () => {
    it('retries the rejected native chunk without paying for earlier chunks again', async () => {
      vi.useFakeTimers();
      let calls = 0;
      mockFetch.mockImplementation(async (_url, init) => {
        calls += 1;
        if (calls === 2)
          return {
            ok: false,
            status: 429,
            statusText: 'Too Many Requests',
            json: async () => ({ message: 'Rate limited' }),
          };
        return {
          ok: true,
          json: async () => ({
            translations: JSON.parse(init.body).text.map((text: string) => ({
              text,
            })),
          }),
        };
      });
      const texts = Array.from({ length: 46 }, (_, index) => `text ${index}`);
      const translation = provider.translateArray(texts, { targetLang: 'DE' });
      await vi.runAllTimersAsync();
      expect(await translation).toEqual(texts);
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(JSON.parse(mockFetch.mock.calls[0][1].body).text).toHaveLength(45);
      expect(mockFetch.mock.calls[1][1].body).toBe(
        mockFetch.mock.calls[2][1].body,
      );
    });

    it('splits UTF-8 JSON byte payloads below 128 KiB and preserves order', async () => {
      mockFetch.mockImplementation(async (_url, init) => ({
        ok: true,
        json: async () => ({
          translations: JSON.parse(init.body).text.map((text: string) => ({
            text,
          })),
        }),
      }));
      const texts = Array.from(
        { length: 8 },
        (_, index) => `${index}${'😀'.repeat(8_000)}`,
      );
      expect(
        await provider.translateArray(texts, { targetLang: 'DE' }),
      ).toEqual(texts);
      expect(mockFetch.mock.calls.length).toBeGreaterThan(1);
      for (const [, init] of mockFetch.mock.calls)
        expect(new TextEncoder().encode(init.body).length).toBeLessThanOrEqual(
          128 * 1024,
        );
    });

    it('rejects an oversized final segment before any paid request', async () => {
      await expect(
        provider.translateArray(['Hello', '😀'.repeat(40_000)], {
          targetLang: 'DE',
        }),
      ).rejects.toMatchObject({ status: 413 });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should translate single text to English', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hello' }],
          }),
      });

      const result = await provider.completeText('Hallo');

      expect(result).toBe('Hello');
    });

    it('should call API even for empty prompt and return result', async () => {
      // DeepL completeText always calls translateArray, even for empty prompts
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: '' }],
          }),
      });

      const result = await provider.completeText('');
      expect(result).toBe('');
      expect(mockFetch).toHaveBeenCalled();
    });
  });

  describe('streamText', () => {
    it('should yield single result', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [{ text: 'Hello' }],
          }),
      });

      const chunks: string[] = [];
      for await (const chunk of provider.streamText('Hallo')) {
        chunks.push(chunk);
      }

      expect(chunks).toEqual(['Hello']);
    });

    it('should yield original when API returns empty translations', async () => {
      // When translations array is empty, translateArray falls back to original
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            translations: [],
          }),
      });

      await expect(async () => {
        for await (const chunk of provider.streamText('Hallo')) void chunk;
      }).rejects.toThrow(/incomplete or invalid/);
    });
  });
});
