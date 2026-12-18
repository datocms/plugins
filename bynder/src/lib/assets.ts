import isEqual from 'lodash-es/isEqual';
import {
  ASSET_TYPES,
  type BynderAsset,
  type BynderAssetType,
  type BynderDocumentV1,
} from '../types';
import {
  type BynderClient,
  type BynderMedia,
  sameAssetId,
} from './bynderClient';
import { isAssetType, isRecord } from './parameters';

// ---------------------------------------------------------------------------
// From Bynder's answer to the stored asset
// ---------------------------------------------------------------------------

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function positiveOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return value === '' ? [] : [value];
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is string => typeof entry === 'string' && entry !== '',
  );
}

/** Bynder sends 0 or 1 for its flags */
function flag(value: unknown): boolean {
  return value === 1 || value === true || value === '1';
}

function fraction(value: number, size: number): number {
  return Math.round(Math.min(Math.max(value / size, 0), 1) * 10000) / 10000;
}

const METAPROPERTY_PREFIX = 'property_';

function metapropertiesOf(media: BynderMedia): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const key of Object.keys(media).sort()) {
    if (!key.startsWith(METAPROPERTY_PREFIX)) continue;
    const values = strings(media[key]);
    if (values.length > 0) {
      result[key.slice(METAPROPERTY_PREFIX.length)] = values;
    }
  }
  return result;
}

function derivativesOf(thumbnails: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isRecord(thumbnails)) return result;
  for (const key of Object.keys(thumbnails).sort()) {
    const url = thumbnails[key];
    // The transformations URL has its own property
    if (key !== 'transformBaseUrl' && typeof url === 'string' && url !== '') {
      result[key] = url;
    }
  }
  return result;
}

/**
 * The asset to store, from what Bynder says about it. Build it from the
 * answer of one asset (`getAsset`): the lists leave out the focus point and
 * the transformations URL.
 */
export function assetFromMedia(media: BynderMedia): BynderAsset {
  const width = positiveOrNull(media.width);
  const height = positiveOrNull(media.height);
  const focus = media.activeOriginalFocusPoint;
  const thumbnails = isRecord(media.thumbnails) ? media.thumbnails : {};

  return {
    id: media.id,
    name: text(media.name),
    type: isAssetType(media.type) ? media.type : 'document',
    description: text(media.description),
    copyright: text(media.copyright),
    tags: strings(media.tags),
    extension: strings(media.extension)[0]?.toLowerCase() ?? null,
    width,
    height,
    fileSize: positiveOrNull(media.fileSize),
    derivatives: derivativesOf(thumbnails),
    originalUrl: textOrNull(media.original),
    videoPreviewUrls: strings(media.videoPreviewURLs),
    transformBaseUrl:
      textOrNull(media.transformBaseUrl) ??
      textOrNull(thumbnails.transformBaseUrl),
    focusPoint:
      isRecord(focus) &&
      typeof focus.x === 'number' &&
      typeof focus.y === 'number' &&
      width !== null &&
      height !== null
        ? { x: fraction(focus.x, width), y: fraction(focus.y, height) }
        : null,
    metaproperties: metapropertiesOf(media),
    dateModified: text(media.dateModified),
  };
}

// ---------------------------------------------------------------------------
// The stored document
// ---------------------------------------------------------------------------

function storedStringRecord(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isRecord(value)) return result;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' && entry !== '') result[key] = entry;
  }
  return result;
}

function storedMetaproperties(value: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (!isRecord(value)) return result;
  for (const [key, entry] of Object.entries(value)) {
    const values = strings(entry);
    if (values.length > 0) result[key] = values;
  }
  return result;
}

/**
 * A stored asset with every property in place, or null when it has no ID, no
 * name or no known type. A document edited by hand, or one from a version
 * with fewer properties, still shows.
 */
function storedAsset(value: unknown): BynderAsset | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    value.id === '' ||
    typeof value.name !== 'string' ||
    !isAssetType(value.type)
  ) {
    return null;
  }

  const focus = value.focusPoint;
  return {
    id: value.id,
    name: value.name,
    type: value.type,
    description: text(value.description),
    copyright: text(value.copyright),
    tags: strings(value.tags),
    extension: textOrNull(value.extension),
    width: positiveOrNull(value.width),
    height: positiveOrNull(value.height),
    fileSize: positiveOrNull(value.fileSize),
    derivatives: storedStringRecord(value.derivatives),
    originalUrl: textOrNull(value.originalUrl),
    videoPreviewUrls: strings(value.videoPreviewUrls),
    transformBaseUrl: textOrNull(value.transformBaseUrl),
    focusPoint:
      isRecord(focus) &&
      typeof focus.x === 'number' &&
      typeof focus.y === 'number'
        ? { x: focus.x, y: focus.y }
        : null,
    metaproperties: storedMetaproperties(value.metaproperties),
    dateModified: text(value.dateModified),
  };
}

export type DocumentErrorCode =
  | 'invalid-json'
  | 'invalid-shape'
  | 'unsupported-version';

export type ParsedDocument =
  | { ok: true; assets: BynderAsset[] }
  | { ok: false; code: DocumentErrorCode };

/** The value behind a field's string, or the error of a string that isn't JSON */
function decoded(
  raw: unknown,
): { value: unknown } | { code: DocumentErrorCode } {
  if (typeof raw !== 'string') return { value: raw };
  try {
    return { value: JSON.parse(raw) };
  } catch {
    return { code: 'invalid-json' };
  }
}

/** The assets of a document's list, each once, or null when one isn't an asset */
function storedAssets(list: readonly unknown[]): BynderAsset[] | null {
  const assets: BynderAsset[] = [];
  for (const entry of list) {
    const asset = storedAsset(entry);
    if (!asset) return null;
    // An asset saved twice shows once
    if (!assets.some((existing) => sameAssetId(existing.id, asset.id))) {
      assets.push(asset);
    }
  }
  return assets;
}

/**
 * Reads what a field stores: the JSON string of a document, or the document
 * itself. An empty value is an empty field.
 */
export function parseDocument(raw: unknown): ParsedDocument {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, assets: [] };
  }

  const result = decoded(raw);
  if ('code' in result) return { ok: false, code: result.code };

  const { value } = result;
  if (value === null) return { ok: true, assets: [] };
  if (!isRecord(value) || !Array.isArray(value.assets)) {
    return { ok: false, code: 'invalid-shape' };
  }
  if (value.version !== 1) {
    const newer = typeof value.version === 'number' && value.version > 1;
    return { ok: false, code: newer ? 'unsupported-version' : 'invalid-shape' };
  }

  const assets = storedAssets(value.assets);
  return assets ? { ok: true, assets } : { ok: false, code: 'invalid-shape' };
}

/** The document of these assets, or null for none: an empty field */
export function buildDocument(
  assets: readonly BynderAsset[],
): BynderDocumentV1 | null {
  return assets.length === 0 ? null : { version: 1, assets: [...assets] };
}

/** The value of the field for these assets */
export function serializeDocument(
  assets: readonly BynderAsset[],
): string | null {
  const document = buildDocument(assets);
  return document === null ? null : JSON.stringify(document, null, 2);
}

/** The list with the item at `from` moved to `to` */
export function moveAsset(
  assets: readonly BynderAsset[],
  from: number,
  to: number,
): BynderAsset[] {
  const next = [...assets];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(to, 0, moved);
  return next;
}

/** Two copies of an asset say the same, whenever Bynder last touched it */
export function sameSnapshot(left: BynderAsset, right: BynderAsset): boolean {
  return isEqual({ ...left, dateModified: '' }, { ...right, dateModified: '' });
}

/**
 * The assets of a value that reads as a document of this plugin with assets
 * in it (its JSON string, or the document itself), or null for anything else
 */
function documentAssets(node: unknown): BynderAsset[] | null {
  if (typeof node === 'string') {
    // Cheap test first: most strings of a record are plain text
    if (!node.includes('"assets"') || !node.trimStart().startsWith('{')) {
      return null;
    }
  } else if (
    !isRecord(node) ||
    node.version !== 1 ||
    !Array.isArray(node.assets)
  ) {
    return null;
  }

  const parsed = parseDocument(node);
  return parsed.ok && parsed.assets.length > 0 ? parsed.assets : null;
}

/**
 * The assets in any value: a record's attributes, with its localized values
 * and its blocks. Every string or object in it that reads as a document of
 * this plugin counts. An asset in several fields counts once.
 */
export function collectAssets(value: unknown): BynderAsset[] {
  const found = new Map<string, BynderAsset>();
  const queue: unknown[] = [value];

  for (let index = 0; index < queue.length; index += 1) {
    const node = queue[index];
    const assets = documentAssets(node);
    if (assets) {
      for (const asset of assets) found.set(asset.id.toUpperCase(), asset);
    } else if (Array.isArray(node)) {
      queue.push(...node);
    } else if (isRecord(node)) {
      queue.push(...Object.values(node));
    }
  }

  return [...found.values()];
}

// ---------------------------------------------------------------------------
// The state of the stored assets in Bynder
// ---------------------------------------------------------------------------

/** What Bynder says now about an asset that a field stores */
export type AssetCheck =
  | {
      /** Bynder no longer has the asset */
      missing: true;
    }
  | {
      missing: false;
      archived: boolean;
      limited: boolean;
      watermarked: boolean;
      /**
       * The asset as Bynder has it now, when that differs from the stored
       * copy; null when the copy is up to date
       */
      fresh: BynderAsset | null;
    };

/**
 * Compares stored assets with Bynder, by ID (upper case). One request reads
 * them all; an asset that Bynder changed since it was stored takes one more,
 * to tell a change of what the field stores from any other change.
 */
export async function checkAssets(
  client: BynderClient,
  assets: readonly BynderAsset[],
  signal?: AbortSignal,
): Promise<Map<string, AssetCheck>> {
  const checks = new Map<string, AssetCheck>();
  if (assets.length === 0) return checks;

  const listed = await client.getAssetsByIds(
    assets.map((asset) => asset.id),
    signal,
  );
  const listedById = new Map(
    listed.map((media) => [media.id.toUpperCase(), media]),
  );

  const touched: BynderAsset[] = [];
  for (const asset of assets) {
    const media = listedById.get(asset.id.toUpperCase());
    if (!media) {
      checks.set(asset.id.toUpperCase(), { missing: true });
      continue;
    }
    checks.set(asset.id.toUpperCase(), {
      missing: false,
      archived: flag(media.archive),
      limited: flag(media.limited),
      watermarked: flag(media.watermarked),
      fresh: null,
    });
    if (text(media.dateModified) !== asset.dateModified) touched.push(asset);
  }

  const details = await client.getAssets(
    touched.map((asset) => asset.id),
    signal,
  );
  touched.forEach((asset, index) => {
    const key = asset.id.toUpperCase();
    const media = details[index];
    const check = checks.get(key);
    if (!media) {
      checks.set(key, { missing: true });
      return;
    }
    if (!check || check.missing) return;
    const fresh = assetFromMedia(media);
    if (!sameSnapshot(fresh, asset)) {
      checks.set(key, { ...check, fresh });
    }
  });

  return checks;
}

/** The assets that Bynder archived or deleted, for the check before publishing */
export type UnavailableAsset = {
  asset: BynderAsset;
  reason: 'archived' | 'deleted';
};

export async function findUnavailableAssets(
  client: BynderClient,
  assets: readonly BynderAsset[],
  signal?: AbortSignal,
): Promise<UnavailableAsset[]> {
  if (assets.length === 0) return [];

  const listed = await client.getAssetsByIds(
    assets.map((asset) => asset.id),
    signal,
  );
  const listedById = new Map(
    listed.map((media) => [media.id.toUpperCase(), media]),
  );

  const unavailable: UnavailableAsset[] = [];
  for (const asset of assets) {
    const media = listedById.get(asset.id.toUpperCase());
    if (!media) {
      unavailable.push({ asset, reason: 'deleted' });
    } else if (flag(media.archive)) {
      unavailable.push({ asset, reason: 'archived' });
    }
  }
  return unavailable;
}

// ---------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------

export type CountNouns = { one: string; other: string };

export const ASSET_NOUNS: CountNouns = { one: 'asset', other: 'assets' };

export const TYPE_LABELS: Record<BynderAssetType, string> = {
  image: 'Image',
  video: 'Video',
  document: 'Document',
  audio: 'Audio',
};

/** "1 asset", "3 assets" */
export function countLabel(count: number, nouns: CountNouns = ASSET_NOUNS) {
  return `${count} ${count === 1 ? nouns.one : nouns.other}`;
}

/** The types in the order the plugin lists them, whatever the order given */
export function orderedTypes(
  types: readonly BynderAssetType[],
): BynderAssetType[] {
  return ASSET_TYPES.filter((type) => types.includes(type));
}

/** The picture that stands for an asset in a list: a small derivative */
export function previewUrl(
  source: Pick<BynderAsset, 'derivatives'>,
): string | null {
  const { derivatives } = source;
  return derivatives.thul ?? derivatives.webimage ?? derivatives.mini ?? null;
}

/** The page of an asset in its portal */
export function portalAssetUrl(portalUrl: string, id: string): string {
  return `${portalUrl.replace(/\/+$/, '')}/media/?mediaId=${encodeURIComponent(id)}`;
}

const TYPE_NOUNS: Record<BynderAssetType, CountNouns> = {
  image: { one: 'image', other: 'images' },
  video: { one: 'video', other: 'videos' },
  document: { one: 'document', other: 'documents' },
  audio: { one: 'audio file', other: 'audio files' },
};

/** What a field picks: "image" for a field of images, "asset" for a mix */
export function nounsFor(types: readonly BynderAssetType[]): CountNouns {
  return types.length === 1 ? TYPE_NOUNS[types[0]] : ASSET_NOUNS;
}

/** "Image · PNG · 600 × 600", without the parts Bynder doesn't know */
export function assetFacts(
  asset: Pick<BynderAsset, 'type' | 'extension' | 'width' | 'height'>,
): string[] {
  const facts = [TYPE_LABELS[asset.type]];
  if (asset.extension) facts.push(asset.extension.toUpperCase());
  if (asset.width !== null && asset.height !== null) {
    facts.push(`${asset.width} × ${asset.height}`);
  }
  return facts;
}
