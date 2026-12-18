import { describe, expect, it } from 'vitest';
import {
  compactViewAssetTypes,
  compactViewLanguage,
  pickedAssetId,
  pickedAssetIds,
  selectionAssets,
} from '../src/lib/compactView';
import type { BynderAsset } from '../src/types';
import { IMAGE_ASSET } from './fixtures';

const IMAGE_ID = IMAGE_ASSET.id;
const VIDEO_ID = '220ADD2F-5DB4-4AEF-BA44AFF6F0BDD374';

/** The GraphQL ID Compact View gives an asset */
const graphqlId = (id: string) => btoa(`(Asset_id ${id})`);

describe('compactViewAssetTypes', () => {
  it("names the types of a field as Compact View's", () => {
    expect(compactViewAssetTypes(['image', 'audio'])).toEqual([
      'IMAGE',
      'AUDIO',
    ]);
  });
});

describe('compactViewLanguage', () => {
  it('follows the interface locale when Compact View has it', () => {
    expect(compactViewLanguage('de')).toBe('de_DE');
    expect(compactViewLanguage('fr-CA')).toBe('fr_FR');
    expect(compactViewLanguage('NL')).toBe('nl_NL');
  });

  it('is English for any other locale', () => {
    expect(compactViewLanguage('it')).toBe('en_US');
    expect(compactViewLanguage('pt-BR')).toBe('en_US');
    expect(compactViewLanguage('')).toBe('en_US');
  });
});

describe('pickedAssetId', () => {
  it('reads the database ID, upper case', () => {
    expect(pickedAssetId({ databaseId: IMAGE_ID.toLowerCase() })).toBe(
      IMAGE_ID,
    );
  });

  it('reads the ID inside the GraphQL ID when there is no database ID', () => {
    expect(pickedAssetId({ id: graphqlId(VIDEO_ID) })).toBe(VIDEO_ID);
  });

  it('answers null for anything else', () => {
    expect(pickedAssetId(null)).toBeNull();
    expect(pickedAssetId('text')).toBeNull();
    expect(pickedAssetId({ databaseId: 'not-an-id' })).toBeNull();
    expect(pickedAssetId({ id: 'not base64 !' })).toBeNull();
    expect(pickedAssetId({ id: btoa('(Collection_id 12)') })).toBeNull();
  });
});

describe('pickedAssetIds', () => {
  it('keeps the order of the selection, each asset once', () => {
    expect(
      pickedAssetIds([
        { databaseId: VIDEO_ID },
        { nothing: true },
        { id: graphqlId(IMAGE_ID) },
        { databaseId: VIDEO_ID.toLowerCase() },
      ]),
    ).toEqual([VIDEO_ID, IMAGE_ID]);
  });
});

describe('selectionAssets', () => {
  const video: BynderAsset = { ...IMAGE_ASSET, id: VIDEO_ID, name: 'Tour' };

  it('keeps the stored copy of an asset that was already in the field', () => {
    const newer = { ...IMAGE_ASSET, name: 'Renamed in Bynder' };

    expect(
      selectionAssets(
        [VIDEO_ID, IMAGE_ID],
        [IMAGE_ASSET],
        new Map([
          [IMAGE_ID, newer],
          [VIDEO_ID, video],
        ]),
      ),
    ).toEqual([video, IMAGE_ASSET]);
  });

  it('leaves out an asset that Bynder could not be read for', () => {
    expect(
      selectionAssets([VIDEO_ID, IMAGE_ID], [IMAGE_ASSET], new Map()),
    ).toEqual([IMAGE_ASSET]);
  });
});
