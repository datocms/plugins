import { describe, expect, it, vi } from 'vitest';
import {
  assetFromMedia,
  checkAssets,
  collectAssets,
  findUnavailableAssets,
  moveAsset,
  parseDocument,
  sameSnapshot,
  serializeDocument,
} from '../src/lib/assets';
import type { BynderClient, BynderMedia } from '../src/lib/bynderClient';
import type { BynderAsset } from '../src/types';
import { IMAGE_ASSET, imageMedia, PORTAL, videoMedia } from './fixtures';

const VIDEO_ASSET = assetFromMedia(videoMedia());

/** A client that answers from lists of assets, and counts its requests */
function fakeClient(listed: BynderMedia[], details: BynderMedia[] = listed) {
  const client = {
    getAssetsByIds: vi.fn(async (ids: readonly string[]) =>
      listed.filter((media) => ids.includes(media.id)),
    ),
    getAssets: vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => details.find((media) => media.id === id) ?? null),
    ),
  };
  return client as typeof client & BynderClient;
}

describe('assetFromMedia', () => {
  it('copies what a website needs to show an image', () => {
    expect(assetFromMedia(imageMedia())).toEqual(IMAGE_ASSET);
  });

  it('reads a video, with what Bynder leaves out as null', () => {
    expect(VIDEO_ASSET).toMatchObject({
      type: 'video',
      extension: 'mp4',
      width: null,
      height: null,
      originalUrl: null,
      focusPoint: null,
      transformBaseUrl: null,
      videoPreviewUrls: [`${PORTAL}/asset/220add2f/mp4/Homepage-tour.mp4`],
    });
  });

  it('keeps the transformations URL of a portal that has them', () => {
    const base = `${PORTAL}/transform/38ca27b5/Wave-logo`;
    expect(
      assetFromMedia(imageMedia({ transformBaseUrl: base })).transformBaseUrl,
    ).toBe(base);
    const inThumbnails = imageMedia({
      thumbnails: { webimage: 'https://x/w', transformBaseUrl: base },
    });
    expect(assetFromMedia(inThumbnails)).toMatchObject({
      transformBaseUrl: base,
      derivatives: { webimage: 'https://x/w' },
    });
  });
});

describe('the stored document', () => {
  it('goes to a string and back', () => {
    const value = serializeDocument([IMAGE_ASSET, VIDEO_ASSET]);
    expect(parseDocument(value)).toEqual({
      ok: true,
      assets: [IMAGE_ASSET, VIDEO_ASSET],
    });
  });

  it('is null for an empty field, and an empty value is an empty field', () => {
    expect(serializeDocument([])).toBeNull();
    expect(parseDocument(null)).toEqual({ ok: true, assets: [] });
    expect(parseDocument('null')).toEqual({ ok: true, assets: [] });
  });

  it('shows an asset saved twice once', () => {
    const twice = { version: 1, assets: [IMAGE_ASSET, IMAGE_ASSET] };
    expect(parseDocument(twice)).toEqual({ ok: true, assets: [IMAGE_ASSET] });
  });

  it('fills the properties a hand-written asset leaves out', () => {
    const parsed = parseDocument({
      version: 1,
      assets: [{ id: 'A', name: 'Bare', type: 'document' }],
    });
    expect(parsed.ok && parsed.assets[0]).toMatchObject({
      id: 'A',
      derivatives: {},
      tags: [],
      originalUrl: null,
      metaproperties: {},
    });
  });

  it('says why it cannot read a value', () => {
    expect(parseDocument('{nope')).toEqual({ ok: false, code: 'invalid-json' });
    expect(parseDocument('["a"]')).toEqual({
      ok: false,
      code: 'invalid-shape',
    });
    expect(parseDocument({ version: 1, assets: [{ id: 'A' }] })).toEqual({
      ok: false,
      code: 'invalid-shape',
    });
    expect(parseDocument({ version: 2, assets: [] })).toEqual({
      ok: false,
      code: 'unsupported-version',
    });
  });

  it('moves an asset to a new place', () => {
    const third: BynderAsset = { ...IMAGE_ASSET, id: 'C' };
    expect(
      moveAsset([IMAGE_ASSET, VIDEO_ASSET, third], 2, 0).map(({ id }) => id),
    ).toEqual(['C', IMAGE_ASSET.id, VIDEO_ASSET.id]);
  });
});

describe('collectAssets', () => {
  it('finds the assets of a record, in localized values and in blocks', () => {
    const attributes = {
      title: { en: 'Hello', it: 'Ciao' },
      // A JSON field, as the API returns it
      cover: serializeDocument([IMAGE_ASSET]),
      localized_cover: { en: serializeDocument([IMAGE_ASSET]), it: null },
      sections: [
        {
          type: 'item',
          attributes: { video: serializeDocument([VIDEO_ASSET]) },
        },
      ],
      other_json: '{"assets": "not ours"}',
      settings: { version: 1, assets: [] },
    };
    expect(collectAssets([attributes]).map(({ id }) => id)).toEqual([
      IMAGE_ASSET.id,
      VIDEO_ASSET.id,
    ]);
  });
});

describe('checkAssets', () => {
  it('asks once when nothing changed', async () => {
    const client = fakeClient([imageMedia(), videoMedia()]);
    const checks = await checkAssets(client, [IMAGE_ASSET, VIDEO_ASSET]);

    expect(client.getAssetsByIds).toHaveBeenCalledTimes(1);
    expect(client.getAssets).toHaveBeenCalledWith([], undefined);
    expect(checks.get(IMAGE_ASSET.id)).toEqual({
      missing: false,
      archived: false,
      limited: false,
      watermarked: false,
      fresh: null,
    });
  });

  it('tells a deleted asset and an archived one', async () => {
    const client = fakeClient([videoMedia({ archive: 1, limited: 1 })]);
    const checks = await checkAssets(client, [IMAGE_ASSET, VIDEO_ASSET]);

    expect(checks.get(IMAGE_ASSET.id)).toEqual({ missing: true });
    expect(checks.get(VIDEO_ASSET.id)).toMatchObject({
      archived: true,
      limited: true,
    });
  });

  it('offers the new copy of an asset that Bynder changed', async () => {
    const renamed = imageMedia({
      name: 'Wave logo 2025',
      dateModified: '2026-02-01T00:00:00Z',
    });
    const checks = await checkAssets(fakeClient([renamed]), [IMAGE_ASSET]);
    const check = checks.get(IMAGE_ASSET.id);

    expect(check).toMatchObject({ missing: false });
    expect(!check?.missing && check?.fresh).toEqual({
      ...IMAGE_ASSET,
      name: 'Wave logo 2025',
      dateModified: '2026-02-01T00:00:00Z',
    });
  });

  it('ignores a change of something the field does not store', async () => {
    const touched = imageMedia({
      dateModified: '2026-02-01T00:00:00Z',
      brandId: 'ANOTHER',
    });
    const checks = await checkAssets(fakeClient([touched]), [IMAGE_ASSET]);

    expect(checks.get(IMAGE_ASSET.id)).toMatchObject({ fresh: null });
    expect(
      sameSnapshot(IMAGE_ASSET, { ...IMAGE_ASSET, dateModified: 'later' }),
    ).toBe(true);
  });

  it('matches IDs whatever their case', async () => {
    const lower = { ...IMAGE_ASSET, id: IMAGE_ASSET.id.toLowerCase() };
    const client = fakeClient([imageMedia()]);
    client.getAssetsByIds.mockResolvedValueOnce([imageMedia()]);
    const checks = await checkAssets(client, [lower]);
    expect(checks.get(IMAGE_ASSET.id)).toMatchObject({ missing: false });
  });
});

describe('findUnavailableAssets', () => {
  it('lists the archived and the deleted', async () => {
    const client = fakeClient([videoMedia({ archive: 1 })]);
    expect(
      await findUnavailableAssets(client, [IMAGE_ASSET, VIDEO_ASSET]),
    ).toEqual([
      { asset: IMAGE_ASSET, reason: 'deleted' },
      { asset: VIDEO_ASSET, reason: 'archived' },
    ]);
  });
});
