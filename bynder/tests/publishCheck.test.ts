import type { OnBeforeItemsPublishCtx } from 'datocms-plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetFromMedia, serializeDocument } from '../src/lib/assets';
import {
  checkBeforePublish,
  unavailableMessage,
} from '../src/lib/publishCheck';
import type { PublishCheck } from '../src/types';
import {
  fakeFetch,
  IMAGE_ASSET,
  imageMedia,
  PORTAL,
  videoMedia,
} from './fixtures';

const VIDEO_ASSET = assetFromMedia(videoMedia());

const ITEM = {
  id: 'record-1',
  attributes: {
    title: 'Home',
    cover: serializeDocument([IMAGE_ASSET, VIDEO_ASSET]),
  },
};

function makeCtx(
  publishCheck: PublishCheck,
  overrides: Record<string, unknown> = {},
) {
  const ctx = {
    plugin: {
      attributes: {
        parameters: { portalUrl: PORTAL, token: 'secret', publishCheck },
      },
    },
    environment: 'main',
    itemTypes: { model: { attributes: { modular_block: false } } },
    currentUserAccessToken: undefined,
    loadFieldsUsingPlugin: vi.fn(async () => [
      { relationships: { item_type: { data: { id: 'model' } } } },
    ]),
    alert: vi.fn(async () => undefined),
    customToast: vi.fn(async () => undefined),
    openConfirm: vi.fn(async (): Promise<unknown> => 'cancel'),
    ...overrides,
  };
  return ctx as typeof ctx & OnBeforeItemsPublishCtx;
}

/** Bynder answers the list of IDs with these assets */
function stubBynder(media: unknown[] | Response) {
  const fetchMock = vi.fn(fakeFetch(() => media));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('unavailableMessage', () => {
  it('names the archived assets, then the deleted ones', () => {
    expect(
      unavailableMessage([
        { asset: IMAGE_ASSET, reason: 'archived' },
        { asset: VIDEO_ASSET, reason: 'deleted' },
        { asset: { ...IMAGE_ASSET, name: 'Poster' }, reason: 'archived' },
      ]),
    ).toBe(
      '“Wave logo” and “Poster” are archived in Bynder. “Homepage tour” is no longer in Bynder.',
    );
  });

  it('counts the names past the fifth', () => {
    const many = Array.from({ length: 7 }, (_, index) => ({
      asset: { ...IMAGE_ASSET, name: `A${index}` },
      reason: 'deleted' as const,
    }));
    expect(unavailableMessage(many)).toBe(
      '“A0”, “A1”, “A2”, “A3”, “A4” and 2 more are no longer in Bynder.',
    );
  });
});

describe('checkBeforePublish', () => {
  it('lets a record with available assets through, without a question', async () => {
    stubBynder([imageMedia(), videoMedia()]);
    const ctx = makeCtx('confirm');

    expect(await checkBeforePublish([ITEM], ctx)).toBe(true);
    expect(ctx.openConfirm).not.toHaveBeenCalled();
  });

  it('asks before publishing an archived asset, and follows the answer', async () => {
    stubBynder([imageMedia({ archive: 1 }), videoMedia()]);
    const cancelled = makeCtx('confirm');
    expect(await checkBeforePublish([ITEM], cancelled)).toBe(false);
    expect(cancelled.openConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Publish with an unavailable asset?',
        content: expect.stringContaining('“Wave logo” is archived in Bynder.'),
      }),
    );

    const confirmed = makeCtx('confirm', {
      openConfirm: vi.fn(async () => 'publish'),
    });
    expect(await checkBeforePublish([ITEM], confirmed)).toBe(true);
  });

  it('stops the publication of a deleted asset when the settings say so', async () => {
    stubBynder([videoMedia()]);
    const ctx = makeCtx('block');

    expect(await checkBeforePublish([ITEM], ctx)).toBe(false);
    expect(ctx.alert).toHaveBeenCalledWith(
      '“Wave logo” is no longer in Bynder. Replace or remove it in this record, then publish again.',
    );
    expect(ctx.openConfirm).not.toHaveBeenCalled();
  });

  it('asks nothing of Bynder when the check is off, no field uses the plugin or the record has no asset', async () => {
    const fetchMock = stubBynder([]);

    expect(await checkBeforePublish([ITEM], makeCtx('off'))).toBe(true);
    expect(
      await checkBeforePublish(
        [ITEM],
        makeCtx('block', { loadFieldsUsingPlugin: vi.fn(async () => []) }),
      ),
    ).toBe(true);
    expect(
      await checkBeforePublish(
        [{ id: 'record-2', attributes: { title: 'No assets' } }],
        makeCtx('block'),
      ),
    ).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never stops a publication because the check failed', async () => {
    stubBynder(new Response('Invalid or expired token', { status: 401 }));
    const ctx = makeCtx('block');

    expect(await checkBeforePublish([ITEM], ctx)).toBe(true);
    expect(ctx.customToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'warning' }),
    );
    expect(ctx.alert).not.toHaveBeenCalled();
  });
});
