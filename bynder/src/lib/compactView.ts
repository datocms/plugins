import type { BynderAsset, BynderAssetType } from '../types';

/*
 * What the picker hands to Bynder's Compact View and reads back from it.
 * Compact View speaks Bynder's GraphQL API; the plugin stores what the REST
 * API says, so only the IDs of the picked assets cross over.
 */

const COMPACT_VIEW_TYPES = {
  image: 'IMAGE',
  video: 'VIDEO',
  document: 'DOCUMENT',
  audio: 'AUDIO',
} as const satisfies Record<BynderAssetType, string>;

export type CompactViewAssetType = (typeof COMPACT_VIEW_TYPES)[BynderAssetType];

/** The asset types of a field, under the names Compact View gives them */
export function compactViewAssetTypes(
  types: readonly BynderAssetType[],
): CompactViewAssetType[] {
  return types.map((type) => COMPACT_VIEW_TYPES[type]);
}

const COMPACT_VIEW_LANGUAGES = {
  en: 'en_US',
  nl: 'nl_NL',
  de: 'de_DE',
  fr: 'fr_FR',
  es: 'es_ES',
} as const;

export type CompactViewLanguage =
  (typeof COMPACT_VIEW_LANGUAGES)[keyof typeof COMPACT_VIEW_LANGUAGES];

function isCompactViewLanguage(
  code: string,
): code is keyof typeof COMPACT_VIEW_LANGUAGES {
  return code in COMPACT_VIEW_LANGUAGES;
}

/** Compact View's language for a DatoCMS interface locale; English otherwise */
export function compactViewLanguage(locale: string): CompactViewLanguage {
  const code = locale.slice(0, 2).toLowerCase();
  return isCompactViewLanguage(code) ? COMPACT_VIEW_LANGUAGES[code] : 'en_US';
}

/** The shape of a Bynder asset ID: 8-4-4-16 hexadecimal digits */
const ASSET_ID = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{16}/i;

function idFromGraphqlId(value: string): string | null {
  // The GraphQL ID of an asset is "(Asset_id <ID>)" in base64
  try {
    return atob(value).match(ASSET_ID)?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * The ID the REST API knows a picked asset by, upper case: its `databaseId`,
 * or the one inside its GraphQL ID when the answer has no `databaseId`.
 */
export function pickedAssetId(picked: unknown): string | null {
  if (typeof picked !== 'object' || picked === null) return null;
  const { databaseId, id } = picked as { databaseId?: unknown; id?: unknown };

  if (typeof databaseId === 'string' && ASSET_ID.test(databaseId)) {
    return databaseId.toUpperCase();
  }
  if (typeof id === 'string') {
    return idFromGraphqlId(id)?.toUpperCase() ?? null;
  }
  return null;
}

/** The IDs of what Compact View returned, each once, in its order */
export function pickedAssetIds(picked: readonly unknown[]): string[] {
  const ids: string[] = [];
  for (const entry of picked) {
    const id = pickedAssetId(entry);
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * The assets of a selection, in its order. An asset that was already in the
 * field keeps its stored copy; a new one comes from `fresh`. An ID in neither
 * is left out.
 */
export function selectionAssets(
  ids: readonly string[],
  stored: readonly BynderAsset[],
  fresh: ReadonlyMap<string, BynderAsset>,
): BynderAsset[] {
  const storedById = new Map(
    stored.map((asset) => [asset.id.toUpperCase(), asset]),
  );
  const assets: BynderAsset[] = [];
  for (const id of ids) {
    const asset = storedById.get(id) ?? fresh.get(id);
    if (asset) assets.push(asset);
  }
  return assets;
}
