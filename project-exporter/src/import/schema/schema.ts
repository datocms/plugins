import {
  isObject,
  type JsonObject,
  type RawSchema,
  type Resource,
  relationshipId,
} from '../dump/format';

export type Field = {
  id: string;
  apiKey: string;
  type: string;
  localized: boolean;
  validators: JsonObject;
  defaultValue: unknown;
};

export type Model = {
  id: string;
  apiKey: string;
  block: boolean;
  singleton: boolean;
  sortable: boolean;
  tree: boolean;
  draftMode: boolean;
  draftSaving: boolean;
  allLocalesRequired: boolean;
  workflowId: string | null;
  fields: Field[];
};

export type Workflow = {
  id: string;
  stages: string[];
  initialStage: string | null;
};

/** The part of a schema that decides what a record can store. */
export type Schema = {
  locales: string[];
  models: Map<string, Model>;
  workflows: Map<string, Workflow>;
};

/**
 * Reads a schema as the dump stores it, which is also how the destination's
 * is fetched: the site with its models and fields included, and the workflows.
 */
export function parseSchema(raw: RawSchema): Schema {
  const included = raw.site.included ?? [];
  const models = new Map<string, Model>();
  for (const entry of included) {
    if (entry.type !== 'item_type') continue;
    const a = entry.attributes;
    models.set(entry.id, {
      id: entry.id,
      apiKey: String(a.api_key),
      block: Boolean(a.modular_block),
      singleton: Boolean(a.singleton),
      sortable: Boolean(a.sortable),
      tree: Boolean(a.tree),
      draftMode: Boolean(a.draft_mode_active),
      draftSaving: Boolean(a.draft_saving_active),
      allLocalesRequired: Boolean(a.all_locales_required),
      workflowId: relationshipId(entry, 'workflow'),
      fields: [],
    });
  }
  for (const entry of included) {
    if (entry.type !== 'field') continue;
    const model = models.get(relationshipId(entry, 'item_type') ?? '');
    if (!model) continue;
    const a = entry.attributes;
    model.fields.push({
      id: entry.id,
      apiKey: String(a.api_key),
      type: String(a.field_type),
      localized: Boolean(a.localized),
      validators: isObject(a.validators) ? a.validators : {},
      defaultValue: a.default_value ?? null,
    });
  }
  const workflows = new Map<string, Workflow>();
  for (const workflow of raw.workflows) {
    workflows.set(workflow.id, {
      id: workflow.id,
      stages: workflow.stages.map((stage) => stage.id),
      initialStage: workflow.stages.find((stage) => stage.initial)?.id ?? null,
    });
  }
  const locales = (raw.site.data.attributes.locales as string[]) ?? [];
  return { locales, models, workflows };
}

/** The model a record or block belongs to. */
export function modelOf(schema: Schema, resource: Resource): Model | undefined {
  return schema.models.get(relationshipId(resource, 'item_type') ?? '');
}

/** JSON with object keys sorted, and lists of strings sorted too. */
function stable(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.map(stable);
    if (value.every((item) => typeof item === 'string')) items.sort();
    return `[${items.join(',')}]`;
  }
  if (isObject(value))
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value ?? null);
}

const MODEL_SETTINGS: [keyof Model, string][] = [
  ['apiKey', 'API key'],
  ['block', 'kind (model or block)'],
  ['singleton', 'single instance setting'],
  ['sortable', 'manual ordering setting'],
  ['tree', 'tree setting'],
  ['draftMode', 'draft/published setting'],
  ['draftSaving', 'invalid drafts setting'],
  ['allLocalesRequired', 'all locales required setting'],
  ['workflowId', 'workflow'],
];

const FIELD_SETTINGS: [keyof Field, string][] = [
  ['apiKey', 'API key'],
  ['type', 'type'],
  ['localized', 'localization setting'],
  ['validators', 'validations'],
  ['defaultValue', 'default value'],
];

/**
 * What differs between the dump's schema and the destination's, in words.
 * Models, fields and workflows are matched by ID. An empty list means a
 * record of the dump can be stored in the destination as it is.
 */
export function schemaDifferences(dump: Schema, destination: Schema): string[] {
  const found: string[] = [];
  if (stable([...dump.locales]) !== stable([...destination.locales]))
    found.push(
      `The locales differ: the dump has ${dump.locales.join(', ')} and this project has ${destination.locales.join(', ')}.`,
    );
  else if (dump.locales.join() !== destination.locales.join())
    found.push(
      `The locales are in a different order: the dump has ${dump.locales.join(', ')} and this project has ${destination.locales.join(', ')}.`,
    );

  for (const model of dump.models.values()) {
    const other = destination.models.get(model.id);
    const name = `${model.block ? 'Block' : 'Model'} “${model.apiKey}”`;
    if (!other) {
      found.push(`${name} is missing from this project.`);
      continue;
    }
    for (const [key, label] of MODEL_SETTINGS)
      if (stable(model[key]) !== stable(other[key]))
        found.push(`${name} differs in its ${label}.`);
    const others = new Map(other.fields.map((field) => [field.id, field]));
    for (const field of model.fields) {
      const match = others.get(field.id);
      if (!match) {
        found.push(
          `${name}: the field “${field.apiKey}” is missing from this project.`,
        );
        continue;
      }
      others.delete(field.id);
      for (const [key, label] of FIELD_SETTINGS)
        if (stable(field[key]) !== stable(match[key]))
          found.push(
            `${name}: the field “${field.apiKey}” differs in its ${label}.`,
          );
    }
    for (const extra of others.values())
      found.push(
        `${name}: this project has a field “${extra.apiKey}” that the dump lacks.`,
      );
  }
  for (const model of destination.models.values())
    if (!dump.models.has(model.id))
      found.push(
        `This project has a ${model.block ? 'block' : 'model'} “${model.apiKey}” that the dump lacks.`,
      );

  for (const workflow of dump.workflows.values()) {
    const other = destination.workflows.get(workflow.id);
    if (!other || stable(other.stages) !== stable(workflow.stages))
      found.push(
        `The workflow ${workflow.id} is missing from this project or has different stages.`,
      );
  }
  return found;
}

/** A short code that is the same for two schemas with no differences. */
export async function schemaFingerprint(schema: Schema): Promise<string> {
  const models = [...schema.models.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((model) => ({
      ...model,
      fields: [...model.fields].sort((a, b) => a.id.localeCompare(b.id)),
    }));
  const workflows = [...schema.workflows.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const text = `${schema.locales.join()}|${stable(models)}|${stable(workflows)}`;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest).slice(0, 4), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
