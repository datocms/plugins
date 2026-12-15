/**
 * Reads and rewrites the content of a record. Everything here is pure: a record
 * goes in as the API returns it with `nested: true`, and what must change comes
 * out in the format the API accepts.
 *
 * @module utils/content
 */

import type { BlockField, BlockUsage, Conversion } from '../types';

export type Values = Record<string, unknown>;

/** A block, as the API returns it with `nested: true` */
export type NestedBlock = {
  type: 'item';
  id: string;
  attributes: Values;
  relationships: { item_type: { data: { type: 'item_type'; id: string } } };
};

type TextNode = {
  type: string;
  children?: TextNode[];
  item?: string | NestedBlock;
  value?: string;
};

type TextValue = { schema: 'dast'; document: TextNode };

/** The same block in every locale. Its copies become one record */
export type BlockGroup = {
  recordId: string;
  copies: Array<{ locale: string | null; block: NestedBlock }>;
};

// =============================================================================
// Helpers
// =============================================================================

function isObject(value: unknown): value is Values {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNestedBlock(value: unknown): value is NestedBlock {
  return isObject(value) && value.type === 'item' && 'attributes' in value;
}

function mapObject(object: Values, fn: (value: unknown) => unknown): Values {
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [key, fn(value)]),
  );
}

/** Compares two JSON values, whatever the order of their keys */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => isSame(item, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => isSame(a[key] ?? null, b[key] ?? null));
  }
  return false;
}

/** The value of a field in each locale, or with no locale if not localized */
function valuesByLocale(
  field: BlockField,
  value: unknown,
): Array<[string | null, unknown]> {
  if (!field.localized) return [[null, value]];
  return isObject(value) ? Object.entries(value) : [];
}

/** The opposite of `valuesByLocale` */
function joinLocales(values: Array<[string | null, unknown]>): unknown {
  if (values.length === 1 && values[0][0] === null) return values[0][1];
  return Object.fromEntries(values);
}

function isBlockNode(node: TextNode): boolean {
  return node.type === 'block' || node.type === 'inlineBlock';
}

function blocksInNode(node: TextNode): NestedBlock[] {
  if (isBlockNode(node)) return [node.item as NestedBlock];
  return (node.children ?? []).flatMap(blocksInNode);
}

/** The blocks right inside the value of a field, in order */
function blocksIn(field: BlockField, value: unknown): NestedBlock[] {
  if (!value) return [];
  if (field.type === 'rich_text') return value as NestedBlock[];
  if (field.type === 'single_block') return [value as NestedBlock];
  return blocksInNode((value as TextValue).document);
}

/** The IDs of the blocks in a field of a record read without `nested: true` */
export function blockIdsIn(field: BlockField, value: unknown): string[] {
  return valuesByLocale(field, value).flatMap(
    ([, localeValue]) => blocksIn(field, localeValue) as unknown as string[],
  );
}

function typeOf(block: NestedBlock): string {
  return block.relationships.item_type.data.id;
}

// =============================================================================
// From blocks to records
// =============================================================================

/**
 * Makes an ID that depends only on the given IDs. A block always gets the same
 * record, so repeating a step finds the record instead of making a second one.
 */
export async function deriveId(...ids: string[]): Promise<string> {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(ids.join(':')),
  );
  const bytes = new Uint8Array(hash).slice(0, 16);
  // DatoCMS IDs are version 4 UUIDs in URL-safe Base64
  bytes[0] &= 0x7f;
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .slice(0, 22);
}

type FoundBlock = { block: NestedBlock; locale: string | null; place: string };

/** Finds the blocks to convert in a record or in another block, at any depth */
function findBlocks(
  usage: BlockUsage,
  itemTypeId: string,
  values: Values,
  parentLocale: string | null = null,
  parentPlace = '',
): FoundBlock[] {
  const fields = usage.fields.get(itemTypeId) ?? [];
  return fields.flatMap((field) =>
    valuesByLocale(field, values[field.apiKey]).flatMap(
      ([ownLocale, value]) => {
        const locale = ownLocale ?? parentLocale;
        const counts = new Map<string, number>();

        return blocksIn(field, value).flatMap((block) => {
          const type = typeOf(block);
          const index = counts.get(type) ?? 0;
          counts.set(type, index + 1);

          const place = `${parentPlace}/${field.id}/${type}/${index}`;
          return type === usage.block.id
            ? [{ block, locale, place }]
            : findBlocks(usage, type, block.attributes, locale, place);
        });
      },
    ),
  );
}

/** Whether a record contains the block, at any depth */
export function containsBlock(
  usage: BlockUsage,
  record: Values,
  recordModelId: string,
): boolean {
  return findBlocks(usage, recordModelId, record).length > 0;
}

/**
 * Finds the blocks to convert in a record. The blocks in the same place of a
 * localized field, one per locale, go together.
 */
export async function groupBlocks(
  usage: BlockUsage,
  modelId: string,
  record: Values,
  recordModelId: string,
): Promise<BlockGroup[]> {
  const copiesByPlace = new Map<string, BlockGroup['copies']>();
  for (const { block, locale, place } of findBlocks(
    usage,
    recordModelId,
    record,
  )) {
    const copies = copiesByPlace.get(place) ?? [];
    copiesByPlace.set(place, [...copies, { locale, block }]);
  }

  return Promise.all(
    [...copiesByPlace.values()].map(async (copies) => ({
      recordId: await deriveId(copies[0].block.id, modelId),
      copies,
    })),
  );
}

/** Copies a value without the IDs of its blocks, so the API makes new blocks */
function withoutBlockIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBlockIds);
  if (isNestedBlock(value)) {
    return {
      type: 'item',
      attributes: mapObject(value.attributes, withoutBlockIds),
      relationships: {
        item_type: { data: { ...value.relationships.item_type.data } },
      },
    };
  }
  return isObject(value) ? mapObject(value, withoutBlockIds) : value;
}

/** The content of the record that a group of blocks becomes */
export function recordContent(
  group: BlockGroup,
  localized: boolean,
  siteLocales: string[],
): Values {
  const [first] = group.copies;
  if (!localized) return withoutBlockIds(first.block.attributes) as Values;

  // A block outside of a localized field shows in every locale of its page
  const byLocale: Array<[string, Values]> =
    first.locale === null
      ? siteLocales.map((locale) => [locale, first.block.attributes])
      : group.copies.map(({ locale, block }) => [
          locale as string,
          block.attributes,
        ]);

  return Object.fromEntries(
    Object.keys(first.block.attributes).map((key) => [
      key,
      Object.fromEntries(
        byLocale.map(([locale, attributes]) => [
          locale,
          withoutBlockIds(attributes[key] ?? null),
        ]),
      ),
    ]),
  );
}

/** Whether a record already holds the given content */
export function hasContent(record: Values, content: Values): boolean {
  return Object.entries(content).every(([key, value]) =>
    isSame(withoutBlockIds(record[key]), value),
  );
}

// =============================================================================
// Links to the records
// =============================================================================

/** The document in the format the API accepts, with IDs in place of blocks */
function withItems(
  node: TextNode,
  itemOf: (block: NestedBlock) => unknown,
): TextNode {
  if (isBlockNode(node)) {
    return { ...node, item: itemOf(node.item as NestedBlock) as string };
  }
  if (!node.children) return node;
  return {
    ...node,
    children: node.children.map((child) => withItems(child, itemOf)),
  };
}

function isBlank(node: TextNode): boolean {
  return node.type === 'span' && !node.value;
}

/** Takes the links to the given records out, with the paragraphs they leave */
function withoutLinks(node: TextNode, recordIds: Set<string>): TextNode {
  if (!node.children) return node;
  const isOurs = (child: TextNode) =>
    child.type === 'inlineItem' && recordIds.has(child.item as string);

  return {
    ...node,
    children: node.children.flatMap((child) => {
      if (isOurs(child)) return [];
      const rest = withoutLinks(child, recordIds);
      const onlyHeldLinks =
        child.type === 'paragraph' &&
        child.children?.some(isOurs) &&
        rest.children?.every(isBlank);
      return onlyHeldLinks ? [] : [rest];
    }),
  };
}

/** Puts a link to its record right after each block */
function withLinks(
  node: TextNode,
  recordOf: (item: unknown) => string | undefined,
): TextNode {
  if (!node.children) return node;
  return {
    ...node,
    children: node.children.flatMap((child) => {
      const recordId = isBlockNode(child) ? recordOf(child.item) : undefined;
      if (!recordId) return [withLinks(child, recordOf)];
      const link: TextNode = { type: 'inlineItem', item: recordId };
      return child.type === 'block'
        ? [child, { type: 'paragraph', children: [link] }]
        : [child, link];
    }),
  };
}

type LinkJob = {
  usage: BlockUsage;
  conversion: Conversion;
  /** The record of each block, by the ID of the block */
  recordIds: Map<string, string>;
  /** False to take the links out */
  linked: boolean;
};

/**
 * The fields to update in a record so that every block has a link to its
 * record next to it, or no longer has it when `linked` is false. Empty when the
 * record is already so.
 */
export function linkChanges(
  usage: BlockUsage,
  conversion: Conversion,
  groups: BlockGroup[],
  record: Values,
  recordModelId: string,
  linked = true,
): Values {
  const recordIds = new Map(
    groups.flatMap(({ recordId, copies }) =>
      copies.map(({ block }) => [block.id, recordId] as const),
    ),
  );
  return changesIn(
    { usage, conversion, recordIds, linked },
    recordModelId,
    record,
  );
}

/** The changes in a record, or in one of its blocks */
function changesIn(job: LinkJob, itemTypeId: string, values: Values): Values {
  const changes: Values = {};
  for (const field of job.usage.fields.get(itemTypeId) ?? []) {
    const byLocale = valuesByLocale(field, values[field.apiKey]);
    const rewritten = byLocale.map(([, value]) =>
      rewriteValue(job, field, value),
    );
    const join = (pick: (index: number) => unknown) =>
      joinLocales(byLocale.map(([locale], index) => [locale, pick(index)]));

    if (rewritten.some(({ changed }) => changed)) {
      changes[field.apiKey] = join((index) => rewritten[index].value);
    }

    const linksField = job.conversion.linksFields.find(
      ({ source }) => source.id === field.id,
    );
    if (!linksField || !job.linked) continue;
    const links = join((index) => {
      const ids = blocksIn(field, byLocale[index][1]).flatMap(
        ({ id }) => job.recordIds.get(id) ?? [],
      );
      return linksField.single ? (ids[0] ?? null) : ids;
    });
    if (!isSame(values[linksField.apiKey], links)) {
      changes[linksField.apiKey] = links;
    }
  }
  return changes;
}

/** A field value in the format the API accepts, with the links up to date */
function rewriteValue(
  job: LinkJob,
  field: BlockField,
  value: unknown,
): { value: unknown; changed: boolean } {
  /** The ID of a block that stays the same, or the block with its changes */
  const itemOf = (block: NestedBlock): unknown => {
    const attributes = changesIn(job, typeOf(block), block.attributes);
    if (Object.keys(attributes).length === 0) return block.id;
    const { type, id, relationships } = block;
    return { type, id, attributes, relationships };
  };

  if (field.type !== 'structured_text' || !value) {
    const items = blocksIn(field, value).map(itemOf);
    return {
      value: field.type === 'rich_text' ? items : (items[0] ?? null),
      changed: items.some((item) => typeof item !== 'string'),
    };
  }

  const { document } = value as TextValue;
  const clean = withoutLinks(
    withItems(document, itemOf),
    new Set(job.recordIds.values()),
  );
  const next = job.linked
    ? withLinks(clean, (item) => job.recordIds.get(item as string))
    : clean;
  return {
    value: { schema: 'dast', document: next },
    changed: !isSame(
      next,
      withItems(document, (block) => block.id),
    ),
  };
}

/**
 * Whether two versions of a record have the same content, apart from the links
 * that the conversion adds.
 */
export function isSameContent(
  conversion: Conversion | null,
  links: Set<string>,
  a: Values,
  b: Values,
): boolean {
  const linksFields = conversion?.linksFields ?? [];

  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);
    if (!isObject(value)) return value;
    if (isNestedBlock(value)) {
      return {
        type: typeOf(value),
        attributes: own(value.attributes, typeOf(value)),
      };
    }
    if (value.schema === 'dast') {
      const { document } = value as TextValue;
      const { children = [], ...root } = withoutLinks(document, links);
      return mapObject(
        {
          ...root,
          // Undoing can leave the paragraph of a link with nothing in it
          children: children.filter(
            (node) => node.type !== 'paragraph' || node.children?.length,
          ),
        },
        clean,
      );
    }
    return mapObject(value, clean);
  };

  const own = (values: Values, itemTypeId: string): Values => {
    const added = linksFields
      .filter(({ source }) => source.itemTypeId === itemTypeId)
      .map(({ apiKey }) => apiKey);
    return Object.fromEntries(
      Object.entries(values)
        .filter(([key]) => key !== 'meta' && !added.includes(key))
        .map(([key, value]) => [key, clean(value)]),
    );
  };

  const modelId = (a.item_type as { id: string }).id;
  return isSame(own(a, modelId), own(b, modelId));
}
