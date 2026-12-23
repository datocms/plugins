import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ctxParamsType } from '@/entrypoints/Config/ctxParams';
import { checkDeepLStyles } from './checkDeepLStyles';
import { isFatalProviderError, normalizeProviderError } from './ProviderErrors';

const params = {
  vendor: 'deepl',
  deeplApiKey: 'key:fx',
  deeplLocales: { en: 'en-GB' },
  deeplStyles: { en: 's-gb', it: 'deleted', 'en-US': 's-gb' },
} as unknown as ctxParamsType;

function stubStyles(status = 200) {
  const styles = [{ style_id: 's-gb', name: 'House', language: 'en-GB' }];
  const fetchMock = vi.fn(
    async (_url: string) =>
      new Response(JSON.stringify({ style_rules: styles }), { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('checkDeepLStyles', () => {
  it('passes when the picked list fits, and asks the API of the plan', async () => {
    const fetchMock = stubStyles();
    await checkDeepLStyles(params, ['en', 'fr']);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      encodeURIComponent('https://api-free.deepl.com/v3/style_rules'),
    );
  });

  it('stops the run on deleted lists and lists of another variant', async () => {
    stubStyles();
    const error = await checkDeepLStyles(params, ['en', 'it', 'en-US']).catch(
      (cause: unknown) => cause,
    );
    expect(error).toHaveProperty(
      'message',
      'The style rules picked for Italian and English (United States) were deleted, or are for another language. Pick others in the plugin settings.',
    );
    expect(
      isFatalProviderError('deepl', normalizeProviderError(error, 'deepl')),
    ).toBe(true);
  });

  it('leaves the run alone when the lists can’t load', async () => {
    stubStyles(503);
    await expect(checkDeepLStyles(params, ['it'])).resolves.toBeUndefined();
  });

  it('asks nothing without a pick for the locales, or for another vendor', async () => {
    const fetchMock = stubStyles();
    await checkDeepLStyles(params, ['fr']);
    await checkDeepLStyles({ ...params, vendor: 'yandex' }, ['it']);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
