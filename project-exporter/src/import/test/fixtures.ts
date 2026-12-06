import type {
  JsonObject,
  RawSchema,
  RecordLine,
  Resource,
} from '../dump/format';

type FieldSpec = {
  apiKey: string;
  type: string;
  localized?: boolean;
  validators?: JsonObject;
  defaultValue?: unknown;
};

export type ModelSpec = {
  id: string;
  block?: boolean;
  singleton?: boolean;
  tree?: boolean;
  sortable?: boolean;
  draftMode?: boolean;
  draftSaving?: boolean;
  workflow?: string;
  fields: FieldSpec[];
};

/** A `schema.json` with the given models; a model's API key is its ID. */
export function rawSchema(
  models: ModelSpec[],
  locales = ['en'],
  workflows: RawSchema['workflows'] = [],
): RawSchema {
  const included: Resource[] = [];
  for (const model of models) {
    included.push({
      id: model.id,
      type: 'item_type',
      attributes: {
        api_key: model.id,
        modular_block: model.block ?? false,
        singleton: model.singleton ?? false,
        tree: model.tree ?? false,
        sortable: model.sortable ?? false,
        draft_mode_active: model.draftMode ?? true,
        draft_saving_active: model.draftSaving ?? false,
      },
      relationships: {
        workflow: {
          data: model.workflow ? { type: 'workflow', id: model.workflow } : null,
        },
      },
    });
    for (const field of model.fields)
      included.push({
        id: `${model.id}.${field.apiKey}`,
        type: 'field',
        attributes: {
          api_key: field.apiKey,
          field_type: field.type,
          localized: field.localized ?? false,
          validators: field.validators ?? {},
          default_value: field.defaultValue ?? null,
        },
        relationships: {
          item_type: { data: { type: 'item_type', id: model.id } },
        },
      });
  }
  return {
    site: { data: { id: 'site', type: 'site', attributes: { locales } }, included },
    workflows,
  };
}

export function resource(
  id: string,
  modelId: string,
  attributes: JsonObject,
  meta: JsonObject = {},
): Resource {
  return {
    id,
    type: 'item',
    attributes,
    relationships: { item_type: { data: { type: 'item_type', id: modelId } } },
    meta,
  };
}

/** A record line; `published` gives the published version's field values. */
export function line(
  id: string,
  modelId: string,
  attributes: JsonObject,
  options: {
    status?: 'draft' | 'updated' | 'published';
    published?: JsonObject;
    meta?: JsonObject;
  } = {},
): RecordLine {
  const status = options.status ?? 'published';
  const meta = {
    status,
    created_at: `2024-01-01T00:00:00.000+00:00`,
    first_published_at: status === 'draft' ? null : '2024-01-02T00:00:00.000+00:00',
    ...options.meta,
  };
  return {
    id,
    current: resource(id, modelId, attributes, meta),
    published:
      status === 'draft'
        ? null
        : resource(id, modelId, options.published ?? attributes, meta),
  };
}
