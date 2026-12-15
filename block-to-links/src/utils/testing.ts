/**
 * A DatoCMS project in memory, for the tests. It does what the API does with
 * the blocks: when a field stops allowing a block, or is deleted, its blocks go
 * away from the draft and from the live version.
 */

import { ApiError, generateId } from '@datocms/cma-client-browser';
import type { CMAClient } from '../types';
import { allowedBlocks } from './usage';

type Json = Record<string, unknown>;
type Block = {
  type: 'item';
  id: string;
  attributes: Json;
  relationships: { item_type: { data: { type: 'item_type'; id: string } } };
};
type Version = 'current' | 'published';
type StoredRecord = {
  id: string;
  modelId: string;
  version: number;
  valid: boolean;
  current: Json;
  published: Json | null;
};
type StoredField = Json & {
  id: string;
  api_key: string;
  field_type: string;
  localized: boolean;
  validators: Json;
  item_type: { id: string };
};
type StoredItemType = Json & {
  id: string;
  name: string;
  api_key: string;
  modular_block: boolean;
  draft_mode_active: boolean;
};

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isBlock = (value: unknown): value is Block =>
  isObject(value) && value.type === 'item' && 'relationships' in value;
const typeOf = (block: Block) => block.relationships.item_type.data.id;

/** Rewrites a value from its leaves up. `undefined` removes what it's in */
function rewrite(value: unknown, fn: (value: unknown) => unknown): unknown {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const next = rewrite(item, fn);
      return next === undefined ? [] : [next];
    });
  }
  if (!isObject(value)) return fn(value);
  const entries = Object.entries(value).map(([key, inner]) => {
    const next = rewrite(inner, fn);
    return [key, next] as const;
  });
  // A node of a Structured text goes away with its block
  if (entries.some(([key, next]) => key === 'item' && next === undefined)) {
    return undefined;
  }
  return fn(
    Object.fromEntries(entries.map(([key, next]) => [key, next ?? null])),
  );
}

function blocksOf(value: unknown): Block[] {
  if (!isObject(value) && !Array.isArray(value)) return [];
  const inner = Object.values(value).flatMap(blocksOf);
  return isBlock(value) ? [value, ...inner] : inner;
}

export function apiError(code: string, details: Json = {}): ApiError {
  return new ApiError({
    request: { url: '/', method: 'PUT', headers: {} },
    response: {
      status: 422,
      statusText: code,
      headers: {},
      body: {
        data: [{ id: '1', type: 'api_error', attributes: { code, details } }],
      },
    },
  } as unknown as ConstructorParameters<typeof ApiError>[0]);
}

export class FakeProject {
  locales = ['en'];
  itemTypes = new Map<string, StoredItemType>();
  fields = new Map<string, StoredField>();
  records = new Map<string, StoredRecord>();
  parameters: Json = {};
  /** Every change made through the client, to check and to count them */
  writes: string[] = [];
  /** Called before each change is made. Throw to refuse it */
  beforeWrite: (name: string, args: unknown[]) => void = () => {};
  /** Called after each change is made. Throw to lose its answer */
  afterWrite: (name: string) => void = () => {};

  // ------------------------------------------------------------------ setup

  addItemType(api_key: string, options: Json = {}): string {
    const id = (options.id as string) ?? generateId();
    this.itemTypes.set(id, {
      name: api_key,
      modular_block: false,
      draft_mode_active: true,
      draft_saving_active: false,
      title_field: null,
      ...options,
      id,
      api_key,
    });
    return id;
  }

  addBlock(api_key: string): string {
    return this.addItemType(api_key, {
      modular_block: true,
      draft_mode_active: false,
    });
  }

  addField(
    itemTypeId: string,
    api_key: string,
    field_type: string,
    { validators = {}, ...options }: Json = {},
  ): string {
    const id = (options.id as string) ?? generateId();
    this.fields.set(id, {
      label: api_key,
      localized: false,
      hint: null,
      default_value: null,
      appearance: {},
      position: this.fieldsOf(itemTypeId).length + 1,
      ...options,
      id,
      api_key,
      field_type,
      validators: validators as Json,
      item_type: { id: itemTypeId },
    });
    return id;
  }

  block(itemTypeId: string, attributes: Json): Block {
    return {
      type: 'item',
      id: generateId(),
      attributes,
      relationships: {
        item_type: { data: { type: 'item_type', id: itemTypeId } },
      },
    };
  }

  addRecord(modelId: string, values: Json, published = false): string {
    const id = generateId();
    this.records.set(id, {
      id,
      modelId,
      version: 1,
      valid: true,
      current: this.withDefaults(modelId, values),
      published: null,
    });
    if (published) this.publish(id);
    return id;
  }

  // ------------------------------------------------------------------ reading

  fieldsOf(itemTypeId: string): StoredField[] {
    return [...this.fields.values()].filter(
      ({ item_type }) => item_type.id === itemTypeId,
    );
  }

  /** Everything in the project, to compare it before and after */
  snapshot(): unknown {
    const content = [...this.records.values()].map((record) => ({
      id: record.id,
      status: this.status(record),
      current: record.current,
      published: record.published,
    }));
    return JSON.parse(
      JSON.stringify([
        [...this.itemTypes.values()],
        [...this.fields.values()],
        content,
        this.parameters,
      ]),
    );
  }

  status({ current, published }: StoredRecord) {
    if (!published) return 'draft';
    return current === published ? 'published' : 'updated';
  }

  private record(id: string): StoredRecord {
    const record = this.records.get(id);
    if (!record) throw apiError('NOT_FOUND');
    return record;
  }

  private read(record: StoredRecord, version: Version, nested?: boolean) {
    const values = record[version] as Json;
    return {
      ...((nested
        ? structuredClone(values)
        : rewrite(values, (value) =>
            isBlock(value) ? value.id : value,
          )) as Json),
      id: record.id,
      type: 'item',
      item_type: { id: record.modelId, type: 'item_type' },
      meta: {
        status: this.status(record),
        current_version: String(record.version),
        is_current_version_valid: record.valid,
      },
    };
  }

  private list({ filter, version, nested }: Json): Json[] {
    const { ids, type } = filter as { ids?: string; type?: string };
    const slice = (version ?? 'published') as Version;
    const all = [...this.records.values()].filter((record) => record[slice]);
    if (ids) {
      return all
        .filter(({ id }) => ids.split(',').includes(id))
        .map((record) => this.read(record, slice, nested as boolean));
    }
    if (!this.itemTypes.get(type as string)?.modular_block) {
      return all
        .filter(({ modelId }) => modelId === type)
        .map((record) => this.read(record, slice, nested as boolean));
    }
    return all
      .flatMap((record) => blocksOf(record[slice]))
      .filter((block) => typeOf(block) === type)
      .map((block) => ({
        ...(rewrite(block.attributes, (value) =>
          isBlock(value) ? value.id : value,
        ) as Json),
        id: block.id,
        meta: {},
      }));
  }

  // ------------------------------------------------------------------ writing

  private withDefaults(itemTypeId: string, values: Json, locales?: string[]) {
    const all: Json = {};
    for (const { api_key, field_type, localized } of this.fieldsOf(
      itemTypeId,
    )) {
      const empty = ['links', 'rich_text'].includes(field_type) ? [] : null;
      const inLocales = locales ?? this.localesOf(itemTypeId, values);
      all[api_key] =
        values[api_key] ??
        (localized
          ? Object.fromEntries(inLocales.map((locale) => [locale, empty]))
          : empty);
    }
    return all;
  }

  private localesOf(itemTypeId: string, values: Json): string[] {
    const localized = this.fieldsOf(itemTypeId).find(
      (field) => field.localized && values[field.api_key],
    );
    return localized
      ? Object.keys(values[localized.api_key] as Json)
      : this.locales;
  }

  /** Turns what a client sends into what's stored, as the API does */
  private store(value: unknown, existing: Map<string, Block>): unknown {
    if (typeof value === 'string') return existing.get(value) ?? value;
    if (Array.isArray(value)) {
      return value.map((item) => this.store(item, existing));
    }
    if (!isObject(value)) return value;
    const stored = Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        key === 'id' || key === 'relationships'
          ? inner
          : this.store(inner, existing),
      ]),
    );
    if (!isBlock(stored)) return stored;
    const before = stored.id ? existing.get(stored.id) : undefined;
    return {
      ...stored,
      id: stored.id ?? generateId(),
      attributes: { ...before?.attributes, ...stored.attributes },
    };
  }

  private publish(id: string) {
    const record = this.record(id);
    record.published = record.current;
    // Every links field of the plugin has the `publish_references` strategy
    const text = JSON.stringify(record.current);
    for (const linked of this.records.values()) {
      if (!linked.published && text.includes(`"${linked.id}"`)) {
        this.publish(linked.id);
      }
    }
  }

  private rewriteContent(fn: (value: unknown) => unknown) {
    for (const record of this.records.values()) {
      const isPublished = record.current === record.published;
      record.current = rewrite(record.current, fn) as Json;
      record.published = isPublished
        ? record.current
        : record.published && (rewrite(record.published, fn) as Json);
    }
  }

  /** Applies `fn` to the values of a field, wherever the field is */
  private rewriteField(field: StoredField, fn: (values: Json) => Json) {
    const itemTypeId = field.item_type.id;
    for (const record of this.records.values()) {
      const isPublished = record.current === record.published;
      const inVersion = (values: Json | null) => {
        if (!values) return null;
        const inner = rewrite(values, (value) =>
          isBlock(value) && typeOf(value) === itemTypeId
            ? { ...value, attributes: fn(value.attributes) }
            : value,
        ) as Json;
        return record.modelId === itemTypeId ? fn(inner) : inner;
      };
      record.current = inVersion(record.current) as Json;
      record.published = isPublished
        ? record.current
        : inVersion(record.published);
    }
  }

  private updateField(id: string, changes: Json): StoredField {
    const field = this.fields.get(id);
    if (!field) throw apiError('NOT_FOUND');
    const next = { ...field, ...changes } as StoredField;
    const removed = allowedBlocks(field as never).filter(
      (blockId) => !allowedBlocks(next as never).includes(blockId),
    );
    this.rewriteField(field, (values) => {
      const { [field.api_key]: value, ...rest } = values;
      const kept = rewrite(value, (inner) =>
        isBlock(inner) && removed.includes(typeOf(inner)) ? undefined : inner,
      );
      return { ...rest, [next.api_key]: kept ?? null };
    });
    this.fields.set(id, next);
    return next;
  }

  private destroyField(id: string) {
    const field = this.fields.get(id);
    if (!field) throw apiError('NOT_FOUND');
    this.rewriteField(field, ({ [field.api_key]: _removed, ...rest }) => rest);
    this.fields.delete(id);
  }

  private destroyItemType(id: string) {
    const inUse = [...this.fields.values()].some(
      (field) =>
        field.item_type.id !== id && allowedBlocks(field as never).includes(id),
    );
    if (inUse) throw apiError('MODULAR_BLOCK_IN_USE');
    const gone = new Set(
      [...this.records.values()]
        .filter(({ modelId }) => modelId === id)
        .map((record) => record.id),
    );
    for (const recordId of gone) this.records.delete(recordId);
    this.rewriteContent((value) =>
      gone.has(value as string) ? undefined : value,
    );
    for (const field of this.fieldsOf(id)) this.fields.delete(field.id);
    this.itemTypes.delete(id);
  }

  // ------------------------------------------------------------------ client

  client(): CMAClient {
    const write =
      <Args extends unknown[], Result>(
        name: string,
        fn: (...args: Args) => Result,
      ) =>
      async (...args: Args): Promise<Result> => {
        this.beforeWrite(name, args);
        const result = fn(...args);
        this.writes.push(name);
        this.afterWrite(name);
        return structuredClone(result);
      };
    const find = <T>(map: Map<string, T>, id: string): T => {
      const value = map.get(id);
      if (!value) throw apiError('NOT_FOUND');
      return structuredClone(value);
    };
    const list = (params: Json) => this.list(params);

    const client = {
      site: { find: async () => ({ locales: this.locales }) },
      menuItems: { list: async () => [] },
      plugins: {
        find: async () => ({ parameters: structuredClone(this.parameters) }),
        update: write('plugins.update', (_id: string, body: Json) => {
          this.parameters = structuredClone(body.parameters) as Json;
        }),
      },
      itemTypes: {
        list: async () => structuredClone([...this.itemTypes.values()]),
        find: async (id: string) => find(this.itemTypes, id),
        create: write('itemTypes.create', (body: Json) => {
          this.addItemType(body.api_key as string, body);
        }),
        update: write('itemTypes.update', (id: string, body: Json) => {
          this.itemTypes.set(id, { ...find(this.itemTypes, id), ...body });
        }),
        destroy: write('itemTypes.destroy', (id: string) =>
          this.destroyItemType(id),
        ),
      },
      fields: {
        list: async (id: string) => structuredClone(this.fieldsOf(id)),
        find: async (id: string) => find(this.fields, id),
        referencing: async (id: string) =>
          structuredClone(
            [...this.fields.values()].filter((field) =>
              allowedBlocks(field as never).includes(id),
            ),
          ),
        create: write('fields.create', (itemTypeId: string, body: Json) => {
          const { api_key, field_type } = body as StoredField;
          const id = this.addField(itemTypeId, api_key, field_type, body);
          const field = this.fields.get(id) as StoredField;
          this.rewriteField(field, (values) =>
            this.withDefaults(itemTypeId, values),
          );
        }),
        update: write('fields.update', (id: string, body: Json) =>
          this.updateField(id, body),
        ),
        destroy: write('fields.destroy', (id: string) => this.destroyField(id)),
      },
      items: {
        list: async (params: Json) => list(params),
        rawList: async ({ page, ...params }: Json) => {
          const { limit, offset = 0 } = page as Record<string, number>;
          const all = list(params);
          return {
            data: all
              .slice(offset, offset + limit)
              .map(({ id, meta, type: _, item_type: __, ...attributes }) => ({
                id,
                meta,
                attributes,
              })),
            meta: { total_count: all.length },
          };
        },
        create: write('items.create', ({ id, item_type, ...body }: Json) => {
          if (this.records.has(id as string)) {
            throw apiError('INVALID_FIELD', {
              field: 'public_id',
              code: 'VALIDATION_UNIQUENESS',
            });
          }
          const modelId = (item_type as { id: string }).id;
          const values = this.store(body, new Map()) as Json;
          this.records.set(id as string, {
            id: id as string,
            modelId,
            version: 1,
            valid: true,
            current: this.withDefaults(modelId, values),
            published: null,
          });
          if (!this.itemTypes.get(modelId)?.draft_mode_active) {
            this.publish(id as string);
          }
        }),
        update: write('items.update', (id: string, { meta, ...body }: Json) => {
          const record = this.record(id);
          const { current_version } = (meta ?? {}) as Json;
          if (current_version && current_version !== String(record.version)) {
            throw apiError('STALE_ITEM_VERSION');
          }
          if (!record.valid) {
            throw apiError('INVALID_FIELD', { code: 'VALIDATION_REQUIRED' });
          }
          const blocks = new Map(
            blocksOf(record.current).map((block) => [block.id, block]),
          );
          record.current = {
            ...record.current,
            ...(this.store(body, blocks) as Json),
          };
          record.version += 1;
          if (!this.itemTypes.get(record.modelId)?.draft_mode_active) {
            this.publish(id);
          }
        }),
        publish: write('items.publish', (id: string) => this.publish(id)),
        destroy: write('items.destroy', (id: string) => {
          this.records.delete(id);
        }),
      },
    };
    return client as unknown as CMAClient;
  }
}
