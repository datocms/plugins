/**
 * Where a block is used, read from the schema.
 *
 * @module utils/usage
 */

import type {
  BlockField,
  BlockFieldType,
  BlockUsage,
  CMAClient,
  Field,
} from '../types';

/** The validators that list the blocks of a field, by field type */
const BLOCK_VALIDATORS: Record<BlockFieldType, string[]> = {
  rich_text: ['rich_text_blocks'],
  single_block: ['single_block_blocks'],
  structured_text: ['structured_text_blocks', 'structured_text_inline_blocks'],
};

function isBlockFieldType(type: string): type is BlockFieldType {
  return type in BLOCK_VALIDATORS;
}

function itemTypesIn(validator: unknown): string[] {
  return (validator as { item_types?: string[] } | undefined)?.item_types ?? [];
}

/** The blocks that a field allows */
export function allowedBlocks(field: Field): string[] {
  if (!isBlockFieldType(field.field_type)) return [];
  return BLOCK_VALIDATORS[field.field_type].flatMap((name) =>
    itemTypesIn(field.validators[name]),
  );
}

/** The validators of a field, without a block in the list of allowed blocks */
export function validatorsWithoutBlock(
  field: Field,
  blockId: string,
): Record<string, unknown> {
  const validators: Record<string, unknown> = { ...field.validators };
  if (!isBlockFieldType(field.field_type)) return validators;

  for (const name of BLOCK_VALIDATORS[field.field_type]) {
    if (!validators[name]) continue;
    validators[name] = {
      ...(validators[name] as Record<string, unknown>),
      item_types: itemTypesIn(validators[name]).filter((id) => id !== blockId),
    };
  }
  return validators;
}

/** The fields that allow a block */
async function fieldsAllowing(
  client: CMAClient,
  blockId: string,
): Promise<BlockField[]> {
  const fields = await client.fields.referencing(blockId);
  return fields.flatMap((field) => {
    const type = field.field_type;
    if (!isBlockFieldType(type) || !allowedBlocks(field).includes(blockId)) {
      return [];
    }
    return {
      id: field.id,
      apiKey: field.api_key,
      label: field.label,
      type,
      localized: field.localized,
      itemTypeId: field.item_type.id,
      direct: false,
    };
  });
}

/**
 * Finds every field that leads to a block: the fields that allow it, then the
 * fields that allow the blocks those fields belong to, up to the models.
 */
export async function loadBlockUsage(
  client: CMAClient,
  blockId: string,
): Promise<BlockUsage> {
  const itemTypes = new Map(
    (await client.itemTypes.list()).map((itemType) => [itemType.id, itemType]),
  );
  const block = itemTypes.get(blockId);
  if (!block) throw new Error('This block no longer exists.');

  const found = new Map<string, BlockField>();
  // A set goes through the blocks added while it's being read, each one once
  const blocksToFind = new Set([blockId]);
  for (const id of blocksToFind) {
    for (const field of await fieldsAllowing(client, id)) {
      const direct = found.get(field.id)?.direct || id === blockId;
      found.set(field.id, { ...field, direct });
      if (itemTypes.get(field.itemTypeId)?.modular_block) {
        blocksToFind.add(field.itemTypeId);
      }
    }
  }

  const fields = new Map<string, BlockField[]>();
  for (const field of found.values()) {
    const siblings = fields.get(field.itemTypeId) ?? [];
    fields.set(field.itemTypeId, [...siblings, field]);
  }
  if (fields.has(blockId)) {
    throw new Error(
      `“${block.name}” can contain itself, so it can't become a model. Remove it from the blocks that its own fields allow, then try again.`,
    );
  }
  return { block, itemTypes, fields };
}

/** The fields where the block can sit, not only inside another block */
export function directFields(usage: BlockUsage): BlockField[] {
  return [...usage.fields.values()].flat().filter((field) => field.direct);
}

/** The models with records that can contain the block */
export function modelsInUse(usage: BlockUsage) {
  return [...usage.fields.keys()]
    .map((id) => usage.itemTypes.get(id))
    .filter((itemType) => itemType !== undefined)
    .filter((itemType) => !itemType.modular_block);
}
