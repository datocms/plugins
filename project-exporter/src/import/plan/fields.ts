import { DumpError } from '../dump/reader';
import { isObject, type JsonObject, type Resource } from '../dump/format';
import { type Field, type Model, modelOf, type Schema } from '../schema/schema';

/** Called with each ID a value holds; what it returns takes the ID's place. */
export type Visitor = {
  record: (id: string) => string;
  /** `depth` is 1 for a block of the record, 2 for a block inside it. */
  block: (id: string, depth: number) => string;
  upload: (id: string) => string;
};

/**
 * Copies the field values of a record or block, passing every record, block
 * and upload ID they hold through the visitor, at any depth: links, files,
 * galleries, SEO images, blocks and Structured Text.
 */
export function mapAttributes(
  schema: Schema,
  model: Model,
  attributes: JsonObject,
  visit: Visitor,
  depth = 1,
): JsonObject {
  const mapped: JsonObject = {};
  for (const field of model.fields)
    if (field.apiKey in attributes)
      mapped[field.apiKey] = mapField(
        schema,
        field,
        attributes[field.apiKey],
        visit,
        depth,
      );
  return mapped;
}

/** One field's value, in every locale, with its IDs passed through. */
export function mapField(
  schema: Schema,
  field: Field,
  value: unknown,
  visit: Visitor,
  depth = 1,
): unknown {
  return perLocale(field, value, (v) =>
    mapValue(schema, field, v, visit, depth),
  );
}

/** What a field holds when it is created empty and filled in later. */
export function emptyValue(field: Field, value: unknown): unknown {
  const empty = ['links', 'gallery', 'rich_text'].includes(field.type)
    ? []
    : null;
  return perLocale(field, value, () => empty);
}

function perLocale(
  field: Field,
  value: unknown,
  map: (value: unknown) => unknown,
): unknown {
  if (!field.localized) return map(value);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([locale, v]) => [locale, map(v)]),
  );
}

function mapValue(
  schema: Schema,
  field: Field,
  value: unknown,
  visit: Visitor,
  depth: number,
): unknown {
  if (value === null || value === undefined) return value;
  const file = (v: unknown) =>
    isObject(v) && typeof v.upload_id === 'string'
      ? { ...v, upload_id: visit.upload(v.upload_id) }
      : v;
  const block = (v: unknown) => mapBlock(schema, v, visit, depth);
  switch (field.type) {
    case 'link':
      return typeof value === 'string' ? visit.record(value) : value;
    case 'links':
      return Array.isArray(value)
        ? value.map((id) => visit.record(String(id)))
        : value;
    case 'file':
      return file(value);
    case 'gallery':
      return Array.isArray(value) ? value.map(file) : value;
    case 'seo':
      return isObject(value) && typeof value.image === 'string'
        ? { ...value, image: visit.upload(value.image) }
        : value;
    case 'single_block':
      return block(value);
    case 'rich_text':
      return Array.isArray(value) ? value.map(block) : value;
    case 'structured_text':
      return isObject(value)
        ? { ...value, document: mapNode(schema, value.document, visit, depth) }
        : value;
    default:
      return value;
  }
}

function mapBlock(
  schema: Schema,
  value: unknown,
  visit: Visitor,
  depth: number,
): Resource {
  if (!isObject(value) || typeof value.id !== 'string')
    throw new DumpError(
      'A block in the dump is stored as an ID only, so its content is missing. Export the dump again.',
    );
  const block = value as Resource;
  const model = modelOf(schema, block);
  if (!model)
    throw new DumpError(
      `The block ${block.id} uses a block model the dump's schema lacks.`,
    );
  return {
    type: 'item',
    id: visit.block(block.id, depth),
    attributes: mapAttributes(
      schema,
      model,
      block.attributes ?? {},
      visit,
      depth + 1,
    ),
    relationships: {
      item_type: { data: { type: 'item_type', id: model.id } },
    },
  };
}

/** A Structured Text node, with the records and blocks it embeds. */
function mapNode(
  schema: Schema,
  node: unknown,
  visit: Visitor,
  depth: number,
): unknown {
  if (!isObject(node)) return node;
  const mapped: JsonObject = { ...node };
  if (node.type === 'itemLink' || node.type === 'inlineItem')
    mapped.item = visit.record(String(node.item));
  else if (node.type === 'block' || node.type === 'inlineBlock')
    mapped.item = mapBlock(schema, node.item, visit, depth);
  if (Array.isArray(node.children))
    mapped.children = node.children.map((child) =>
      mapNode(schema, child, visit, depth),
    );
  return mapped;
}

/**
 * Whether these values leave empty a field that has a default value, in the
 * record itself or in a block at any depth. When the API creates a record or
 * a block it fills such a field with the default, so the empty value has to
 * be written once more afterwards. An update creates only blocks, so there
 * only the fields of blocks count.
 */
export function leavesDefaultEmpty(
  schema: Schema,
  model: Model,
  attributes: JsonObject,
  where: 'anywhere' | 'blocks' = 'anywhere',
): boolean {
  const inBlock = (value: unknown): boolean => {
    if (!isObject(value)) return false;
    const blockModel = modelOf(schema, value as Resource);
    return Boolean(
      blockModel &&
        isObject(value.attributes) &&
        leavesDefaultEmpty(schema, blockModel, value.attributes),
    );
  };
  const inNode = (node: unknown): boolean =>
    isObject(node) &&
    (((node.type === 'block' || node.type === 'inlineBlock') &&
      inBlock(node.item)) ||
      (Array.isArray(node.children) && node.children.some(inNode)));
  const inValue = (field: Field, value: unknown, fallback: unknown) => {
    // The API applies a default only when it is neither null nor false.
    if (value === null || value === undefined)
      return where === 'anywhere' && fallback != null && fallback !== false;
    if (field.type === 'single_block') return inBlock(value);
    if (field.type === 'rich_text')
      return Array.isArray(value) && value.some(inBlock);
    if (field.type === 'structured_text')
      return isObject(value) && inNode(value.document);
    return false;
  };
  return model.fields.some((field) => {
    if (!(field.apiKey in attributes)) return false;
    const value = attributes[field.apiKey];
    if (!field.localized) return inValue(field, value, field.defaultValue);
    if (!isObject(value)) return false;
    const defaults = isObject(field.defaultValue) ? field.defaultValue : {};
    return Object.entries(value).some(([locale, v]) =>
      inValue(field, v, defaults[locale]),
    );
  });
}

/** Whether the API refuses a record whose field is empty. */
export function mustHaveValue(field: Field): boolean {
  const { required, size, length } = field.validators as {
    required?: unknown;
    size?: { min?: number; eq?: number };
    length?: { min?: number; eq?: number };
  };
  return (
    required !== undefined ||
    (size?.min ?? size?.eq ?? 0) > 0 ||
    (length?.min ?? length?.eq ?? 0) > 0
  );
}
