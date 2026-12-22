import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEEPL_TARGETS } from '../../../utils/translation/DeepLMap';
import { parseTargets, useDeepLTargets } from './useDeepLTargets';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useDeepLTargets', () => {
  it('loads the targets, without the source-only languages', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            { lang: 'en-AU', usable_as_target: true },
            { lang: 'xx', usable_as_target: false },
          ]),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDeepLTargets('key:fx', true));
    await waitFor(() => expect(result.current).toEqual(['en-AU']));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the built-in list when the request fails', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDeepLTargets('key', false));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(DEEPL_TARGETS);
  });

  it('rejects an error relayed with HTTP 200', () => {
    expect(parseTargets({ message: 'Forbidden' })).toBeNull();
    expect(parseTargets([])).toBeNull();
  });
});
