/**
 * The schema changes of a conversion. Every function here can run again after
 * it stopped halfway: it looks at what's there and does only the rest.
 *
 * @module utils/schema
 */

import type { ApiTypes } from '@datocms/cma-client-browser';
import type {
  BlockField,
  BlockUsage,
  CMAClient,
  Conversion,
  Field,
  ItemType,
  LinksField,
  ShareCallback,
} from '../types';
import { deriveId, isSame } from './content';
import {
  allowedBlocks,
  directFields,
  modelsInUse,
  validatorsWithoutBlock,
} from './usage';

/** Maximum length for DatoCMS API keys */
const API_KEY_MAX_LENGTH = 40;

// =============================================================================
// Names
// =============================================================================

/** 1 → a, 2 → b, 27 → aa. An API key can't have a number after an underscore */
function letters(n: number): string {
  let result = '';
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    result = String.fromCharCode(97 + ((rest - 1) % 26)) + result;
  }
  return result;
}

/** Adds a suffix to an API key, and a letter when the result is taken */
export function uniqueApiKey(
  base: string,
  suffix: string,
  isTaken: (apiKey: string, attempt: number) => boolean,
): { apiKey: string; attempt: number } {
  for (let attempt = 0; ; attempt++) {
    const end = attempt === 0 ? suffix : `${suffix}_${letters(attempt)}`;
    const start = base.slice(0, API_KEY_MAX_LENGTH - end.length);
    const apiKey = `${start.replace(/_+$/, '')}${end}`;
    if (!isTaken(apiKey, attempt)) return { apiKey, attempt };
  }
}

/** “Quote (Links)”, then “Quote (Links 1)” when it's taken */
function nameWith(name: string, suffix: string, attempt: number): string {
  return `${name} (${suffix}${attempt === 0 ? '' : ` ${attempt}`})`;
}

// =============================================================================
// Plan
// =============================================================================

/** Decides everything that a conversion adds to the schema */
export async function planConversion(
  client: CMAClient,
  usage: BlockUsage,
  modelId: string,
  options: { replace: boolean; publish: boolean },
): Promise<Conversion> {
  const { block, itemTypes } = usage;
  const models = modelsInUse(usage);
  const taken = [...itemTypes.values()];
  const { apiKey, attempt } = uniqueApiKey(
    block.api_key.endsWith('s') ? block.api_key : `${block.api_key}s`,
    '_conv',
    (key, n) =>
      taken.some(
        ({ api_key, name }) =>
          api_key === key || name === nameWith(block.name, 'Converted', n),
      ),
  );

  const linksFields: Conversion['linksFields'] = [];
  const textFields: Conversion['textFields'] = [];
  for (const field of directFields(usage)) {
    const siblings = await client.fields.list(field.itemTypeId);
    const source = siblings.find(({ id }) => id === field.id) as Field;

    if (field.type === 'structured_text') {
      textFields.push({
        id: field.id,
        recordLinks: source.validators.structured_text_links as Record<
          string,
          unknown
        >,
      });
      continue;
    }

    const links = uniqueApiKey(
      field.apiKey,
      '_links',
      (key, n) =>
        siblings.some(
          ({ api_key, label }) =>
            api_key === key || label === nameWith(field.label, 'Links', n),
        ) ||
        linksFields.some(
          (other) =>
            other.source.itemTypeId === field.itemTypeId &&
            other.apiKey === key,
        ),
    );
    linksFields.push({
      id: await deriveId(field.id, modelId),
      apiKey: links.apiKey,
      label: nameWith(field.label, 'Links', links.attempt),
      single: field.type === 'single_block',
      source: {
        id: field.id,
        itemTypeId: field.itemTypeId,
        apiKey: field.apiKey,
        label: field.label,
        hint: source.hint,
        position: source.position,
        validators: Object.fromEntries(
          Object.entries(source.validators).filter(
            ([name]) => name === 'size' || name === 'required',
          ),
        ),
      },
    });
  }

  return {
    stage: 'copying',
    block: { id: block.id, name: block.name, apiKey: block.api_key },
    model: {
      id: modelId,
      name: nameWith(block.name, 'Converted', attempt),
      apiKey,
      localized: modelsInUse(usage).some((model) =>
        usage.fields.get(model.id)?.some(({ localized }) => localized),
      ),
      draftMode: models.some((model) => model.draft_mode_active),
      draftSaving: models.some((model) => model.draft_saving_active),
    },
    replace: options.replace,
    publish: options.replace || options.publish,
    linksFields,
    textFields,
  };
}

/** Stops when a field started to allow the block after the conversion began */
export function assertUsageIsPlanned(
  usage: BlockUsage,
  conversion: Conversion,
): void {
  const planned = new Set([
    ...conversion.linksFields.map(({ source }) => source.id),
    ...conversion.textFields.map(({ id }) => id),
  ]);
  const extra = directFields(usage).find(({ id }) => !planned.has(id));
  if (!extra) return;

  const parent = usage.itemTypes.get(extra.itemTypeId)?.name;
  throw new Error(
    `The field “${extra.label}” of “${parent}” started to allow “${conversion.block.name}” after the conversion began. Remove the block from that field, then continue.`,
  );
}

// =============================================================================
// What a conversion adds
// =============================================================================

/** The share of the fields that's done, from 0 to 1, and the next one */
type FieldCallback = (share: number, label: string) => void;

/** Creates the new model, its fields, and the fields that link to it */
export async function addSchema(
  client: CMAClient,
  usage: BlockUsage,
  conversion: Conversion,
  siteLocales: string[],
  onField: FieldCallback,
): Promise<void> {
  await addModel(client, usage, conversion, siteLocales, (share, label) =>
    onField(share / 2, label),
  );

  const fields = directFields(usage);
  const { linksFields } = conversion;
  for (const [index, linksField] of linksFields.entries()) {
    const source = fields.find(({ id }) => id === linksField.source.id);
    if (!source) continue;
    onField(0.5 + index / linksFields.length / 2, linksField.label);
    await addLinksField(client, conversion, linksField, source);
  }
  for (const { id } of conversion.textFields) {
    await allowRecordLinks(client, conversion, id);
  }
}

async function addModel(
  client: CMAClient,
  usage: BlockUsage,
  { model }: Conversion,
  siteLocales: string[],
  onField: FieldCallback,
): Promise<void> {
  if (!usage.itemTypes.has(model.id)) {
    await client.itemTypes.create({
      id: model.id,
      name: model.name,
      api_key: model.apiKey,
      sortable: true,
      draft_mode_active: model.draftMode,
      draft_saving_active: model.draftSaving,
      collection_appearance: 'table',
    } as ApiTypes.ItemTypeCreateSchema);
  }

  const done = new Set(
    (await client.fields.list(model.id)).map(({ id }) => id),
  );
  // A slug field needs the field it takes its value from
  const fields = (await client.fields.list(usage.block.id)).sort(
    (a, b) =>
      Number(a.field_type === 'slug') - Number(b.field_type === 'slug') ||
      a.position - b.position,
  );

  for (const [index, field] of fields.entries()) {
    const id = await deriveId(field.id, model.id);
    if (done.has(id)) continue;
    onField(index / fields.length, field.label);
    await client.fields.create(model.id, {
      id,
      label: field.label,
      api_key: field.api_key,
      field_type: field.field_type,
      hint: field.hint,
      localized: model.localized,
      validators: await withNewTitleField(field.validators, model.id),
      appearance: field.appearance,
      default_value: model.localized
        ? Object.fromEntries(
            siteLocales.map((locale) => [locale, field.default_value]),
          )
        : field.default_value,
      position: field.position,
    } as unknown as ApiTypes.FieldCreateSchema);
  }

  const titleField =
    fields.find(({ id }) => id === usage.block.title_field?.id) ??
    fields.find(({ field_type }) => field_type === 'string');
  if (titleField && !done.has(await deriveId(titleField.id, model.id))) {
    await client.itemTypes.update(model.id, {
      title_field: {
        type: 'field',
        id: await deriveId(titleField.id, model.id),
      },
    });
  }
}

/** A slug validator points to another field of the block: use its copy */
async function withNewTitleField(
  validators: Record<string, unknown>,
  modelId: string,
): Promise<Record<string, unknown>> {
  const slug = validators.slug_title_field as
    | { title_field_id: string }
    | undefined;
  if (!slug) return validators;
  return {
    ...validators,
    slug_title_field: {
      ...slug,
      title_field_id: await deriveId(slug.title_field_id, modelId),
    },
  };
}

async function addLinksField(
  client: CMAClient,
  { model }: Conversion,
  { id, apiKey, label, single, source }: LinksField,
  { localized }: BlockField,
): Promise<void> {
  const siblings = await client.fields.list(source.itemTypeId);
  if (siblings.some((field) => field.id === id)) return;

  await client.fields.create(source.itemTypeId, {
    id,
    label,
    api_key: apiKey,
    field_type: single ? 'link' : 'links',
    localized,
    validators: {
      [single ? 'item_item_type' : 'items_item_type']: {
        item_types: [model.id],
        // The records go live with the page, as the blocks did
        on_publish_with_unpublished_references_strategy: 'publish_references',
      },
    },
    appearance: {
      editor: single ? 'link_embed' : 'links_embed',
      parameters: {},
      addons: [],
    },
    position: source.position + 1,
    fieldset: siblings.find((field) => field.id === source.id)?.fieldset,
  } as unknown as ApiTypes.FieldCreateSchema);
}

function linksOf(field: Pick<Field, 'validators'>) {
  return (field.validators.structured_text_links ?? { item_types: [] }) as {
    item_types: string[];
    on_publish_with_unpublished_references_strategy?: string;
  };
}

async function allowRecordLinks(
  client: CMAClient,
  { model }: Conversion,
  fieldId: string,
): Promise<void> {
  const field = await client.fields.find(fieldId);
  const links = linksOf(field);
  if (links.item_types.includes(model.id)) return;

  await client.fields.update(fieldId, {
    validators: {
      ...field.validators,
      structured_text_links: {
        ...links,
        item_types: [...links.item_types, model.id],
        // It's one setting for every linked model: leave the user's choice
        ...(links.item_types.length === 0 && {
          on_publish_with_unpublished_references_strategy: 'publish_references',
        }),
      },
    },
  } as unknown as ApiTypes.FieldUpdateSchema);
}

/**
 * Whether the new records must be published before the records that link to
 * them: a Structured text field can refuse links to unpublished records.
 */
export function mustPublishFirst({ textFields }: Conversion): boolean {
  return textFields.some(({ recordLinks }) => {
    const links = linksOf({
      validators: { structured_text_links: recordLinks },
    });
    return (
      links.item_types.length > 0 &&
      links.on_publish_with_unpublished_references_strategy !==
        'publish_references'
    );
  });
}

/** Removes what `addSchema` added. Deleting the model deletes its records */
export async function removeSchema(
  client: CMAClient,
  itemTypes: Map<string, ItemType>,
  { model, linksFields, textFields }: Conversion,
  onProgress: ShareCallback,
): Promise<void> {
  // The last step deletes the model, with its records
  const stepsCount = linksFields.length + 1;
  for (const [index, { id, source }] of linksFields.entries()) {
    const parent = itemTypes.get(source.itemTypeId);
    if (!parent) continue;
    onProgress(index / stepsCount, parent.name);
    const siblings = await client.fields.list(source.itemTypeId);
    if (siblings.some((field) => field.id === id)) {
      await client.fields.destroy(id);
    }
  }
  onProgress(linksFields.length / stepsCount);
  if (!itemTypes.has(model.id)) return;

  for (const { id, recordLinks } of textFields) {
    const field = await client.fields.find(id);
    if (!linksOf(field).item_types.includes(model.id)) continue;
    await client.fields.update(id, {
      validators: { ...field.validators, structured_text_links: recordLinks },
    } as unknown as ApiTypes.FieldUpdateSchema);
  }
  await client.itemTypes.destroy(model.id);
}

// =============================================================================
// Replacing the block
// =============================================================================

/**
 * Deletes the block. When a field stops allowing a block, or is deleted, the
 * API deletes the blocks too, so every block must have its copy by now.
 *
 * @returns What the user should know about the result
 */
export async function replaceBlock(
  client: CMAClient,
  itemTypes: ItemType[],
  { block, model, linksFields, textFields }: Conversion,
  onProgress: ShareCallback,
): Promise<string[]> {
  // The last step deletes the block itself
  const stepsCount = linksFields.length + textFields.length + 1;
  const onField = (index: number, itemTypeId: string) =>
    onProgress(
      index / stepsCount,
      itemTypes.find(({ id }) => id === itemTypeId)?.name,
    );

  const looserFields: string[] = [];
  for (const [index, linksField] of linksFields.entries()) {
    onField(index, linksField.source.itemTypeId);
    const fieldStays = await replaceField(client, block.id, linksField);
    const { label, validators } = linksField.source;
    if (fieldStays && !isSame(withoutMinimum(validators), validators)) {
      looserFields.push(`“${label}”`);
    }
  }
  for (const [index, { id }] of textFields.entries()) {
    const field = await client.fields.find(id);
    onField(linksFields.length + index, field.item_type.id);
    if (allowedBlocks(field).includes(block.id)) {
      await disallowBlock(client, field, block.id);
    }
  }

  onField(stepsCount - 1, block.id);
  const latest = await client.itemTypes.list();
  if (latest.some(({ id }) => id === block.id)) {
    await client.itemTypes.destroy(block.id);
  }
  const renameProblem = await renameModel(client, model.id, block);
  return [
    ...(renameProblem ? [renameProblem] : []),
    ...(looserFields.length > 0
      ? [
          `These fields still allow other blocks, and can now be empty because some of their blocks became links: ${looserFields.join(', ')}.`,
        ]
      : []),
  ];
}

/**
 * The validators of a field, when a part of its blocks moves to another field.
 * If it still had to have a value, the records left with none couldn't be saved
 */
function withoutMinimum(
  validators: Record<string, unknown>,
): Record<string, unknown> {
  const { required: _required, size, ...rest } = validators;
  const { max, eq } = (size ?? {}) as { max?: number; eq?: number };
  const limit = max ?? eq;
  return limit === undefined ? rest : { ...rest, size: { max: limit } };
}

async function disallowBlock(client: CMAClient, field: Field, blockId: string) {
  const validators = validatorsWithoutBlock(field, blockId);
  await client.fields.update(field.id, {
    // In a Structured text the links stay in the text, so it isn't empty
    validators:
      field.field_type === 'structured_text'
        ? validators
        : withoutMinimum(validators),
  } as unknown as ApiTypes.FieldUpdateSchema);
}

/**
 * Leaves the other blocks of the field where they are. When there are none, the
 * links field takes the place of the field.
 *
 * @returns Whether the field stays, for its other blocks
 */
async function replaceField(
  client: CMAClient,
  blockId: string,
  { id, source }: LinksField,
): Promise<boolean> {
  const siblings = await client.fields.list(source.itemTypeId);
  const field = siblings.find((sibling) => sibling.id === source.id);
  const linksField = siblings.find((sibling) => sibling.id === id);
  if (!linksField)
    throw new Error(`The links field of “${source.label}” was deleted.`);

  if (field) {
    const allowed = allowedBlocks(field);
    if (allowed.some((allowedId) => allowedId !== blockId)) {
      if (allowed.includes(blockId))
        await disallowBlock(client, field, blockId);
      return true;
    }
    await client.fields.destroy(field.id);
  }
  if (linksField.api_key === source.apiKey) return false;

  await client.fields.update(id, {
    label: source.label,
    api_key: source.apiKey,
    hint: source.hint,
    position: source.position,
    validators: { ...linksField.validators, ...source.validators },
  } as unknown as ApiTypes.FieldUpdateSchema);
  return false;
}

async function renameModel(
  client: CMAClient,
  modelId: string,
  { name, apiKey }: Conversion['block'],
): Promise<string | undefined> {
  try {
    await client.itemTypes.update(modelId, { name, api_key: apiKey });
    const menuItems = await client.menuItems.list();
    const menuItem = menuItems.find(
      ({ item_type }) => item_type?.id === modelId,
    );
    if (menuItem) await client.menuItems.update(menuItem.id, { label: name });
    return undefined;
  } catch (error) {
    console.error('The new model could not be renamed:', error);
    return `The new model couldn't take the name “${name}” and the API key “${apiKey}”. Rename it in the schema.`;
  }
}
