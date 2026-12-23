import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDeepLStyles } from './useDeepLStyles';

const style = (index: number) => ({
  style_id: `s-${index}`,
  name: `Style ${index}`,
  language: 'en',
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useDeepLStyles', () => {
  it('loads every page', async () => {
    const all = Array.from({ length: 30 }, (_, index) => style(index));
    const fetchMock = vi.fn(async (proxied: string) => {
      const url = new URL(new URL(proxied).searchParams.get('url') ?? '');
      const page = Number(url.searchParams.get('page'));
      return new Response(
        JSON.stringify({ style_rules: all.slice(page * 25, page * 25 + 25) }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDeepLStyles('key:fx', true));
    await waitFor(() => expect(result.current.status).toBe('success'));
    expect(result.current.styles).toEqual(all);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails on an error relayed with HTTP 200', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'Forbidden' }))),
    );
    const { result } = renderHook(() => useDeepLStyles('key', false));
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('stops when the pages never end', async () => {
    const full = Array.from({ length: 25 }, (_, index) => style(index));
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ style_rules: full })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useDeepLStyles('key', false));
    await waitFor(() => expect(result.current.status).toBe('success'));
    expect(fetchMock).toHaveBeenCalledTimes(40);
  });

  it('drops the lists of the previous key', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const isFirst = String(
        new Headers(init.headers).get('Authorization'),
      ).endsWith('first');
      // The answer of the first key arrives last
      if (isFirst) await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(
        JSON.stringify({ style_rules: [style(isFirst ? 1 : 2)] }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const { result, rerender } = renderHook(
      ({ key }) => useDeepLStyles(key, false),
      { initialProps: { key: 'first' } },
    );
    rerender({ key: 'second' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(result.current.styles).toEqual([style(2)]);
  });
});
