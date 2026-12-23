import { afterEach, describe, expect, it, vi } from 'vitest';
import { BynderClient, BynderClientError } from '../src/lib/bynderClient';
import { fakeFetch, imageMedia, PORTAL, videoMedia } from './fixtures';

const client = new BynderClient({ portalUrl: `${PORTAL}/`, token: 'secret' });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BynderClient', () => {
  it('asks the portal with the token', async () => {
    const requests: Array<{ url: URL; init?: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      fakeFetch((url, init) => {
        requests.push({ url, init });
        return [imageMedia(), { name: 'No ID' }];
      }),
    );

    const found = await client.getAssetsByIds([imageMedia().id]);

    expect(found.map(({ id }) => id)).toEqual([imageMedia().id]);
    const [{ url, init }] = requests;
    expect(url.origin + url.pathname).toBe(`${PORTAL}/api/v4/media/`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      ids: imageMedia().id,
      limit: '50',
    });
    expect(init?.headers).toEqual({ Authorization: 'Bearer secret' });
  });

  it('reads many IDs in requests of fifty, each ID once', async () => {
    const asked: string[][] = [];
    vi.stubGlobal(
      'fetch',
      fakeFetch((url) => {
        asked.push((url.searchParams.get('ids') ?? '').split(','));
        return [];
      }),
    );

    const ids = Array.from({ length: 120 }, (_, index) => `id-${index}`);
    await client.getAssetsByIds([...ids, 'ID-0']);

    expect(asked.map((chunk) => chunk.length)).toEqual([50, 50, 20]);
    expect(asked[0][0]).toBe('ID-0');
  });

  it('answers null for an asset that Bynder no longer has', async () => {
    vi.stubGlobal(
      'fetch',
      fakeFetch((url) =>
        url.pathname.includes(videoMedia().id)
          ? videoMedia()
          : new Response('{"message":"Media not found"}', { status: 404 }),
      ),
    );

    expect(await client.getAssets(['GONE', videoMedia().id])).toEqual([
      null,
      videoMedia(),
    ]);
  });

  it('says which kind of failure happened', async () => {
    vi.stubGlobal(
      'fetch',
      fakeFetch(
        () => new Response('Invalid or expired token', { status: 401 }),
      ),
    );
    await expect(client.checkConnection()).rejects.toMatchObject({
      code: 'http',
      status: 401,
    });

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(client.checkConnection()).rejects.toMatchObject({
      code: 'network',
    });

    vi.stubGlobal(
      'fetch',
      fakeFetch(() => new Response('<html>', { status: 200 })),
    );
    await expect(client.checkConnection()).rejects.toBeInstanceOf(
      BynderClientError,
    );
  });

  it('lets an aborted request through as an abort', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    await expect(client.checkConnection()).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
