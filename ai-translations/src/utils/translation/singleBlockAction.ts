import type {
  ExecuteFieldDropdownActionCtx,
  FieldDropdownActionsCtx,
} from 'datocms-plugin-sdk';
import { formatLocaleWithCode } from '../localeUtils';
import { generateRecordContext } from './TranslateField';

export type FormBlock = Record<string, unknown> & { itemTypeId: string };

export function isFormBlock(value: unknown): value is FormBlock {
  return (
    typeof value === 'object' &&
    value !== null &&
    'itemTypeId' in value &&
    typeof value.itemTypeId === 'string'
  );
}

export function singleBlockSource(
  ctx: FieldDropdownActionsCtx | ExecuteFieldDropdownActionCtx,
): FormBlock[] {
  if (
    ctx.parentField ||
    ctx.disabled ||
    !ctx.field.attributes.localized ||
    ctx.field.attributes.appearance.editor !== 'rich_text'
  )
    return [];
  const field = ctx.formValues[ctx.field.attributes.api_key] as
    | Record<string, unknown>
    | undefined;
  const source = field?.[ctx.locale];
  return Array.isArray(source) && source.every(isFormBlock) ? source : [];
}

export async function appendTranslatedBlock(
  ctx: ExecuteFieldDropdownActionCtx,
  targetLocale: string,
): Promise<void> {
  const source = singleBlockSource(ctx);
  const locales = ctx.formValues.internalLocales;
  if (
    !source.length ||
    !Array.isArray(locales) ||
    !locales.includes(targetLocale) ||
    targetLocale === ctx.locale
  )
    return;

  const fieldKey = ctx.field.attributes.api_key;
  const target = (ctx.formValues[fieldKey] as Record<string, unknown>)[
    targetLocale
  ];
  if (target !== undefined && target !== null && !Array.isArray(target)) {
    await ctx.alert(
      'The target blocks are unavailable. Reopen the field and try again.',
    );
    return;
  }

  // The picker stays open during translation so the editor cannot change the
  // block order between choosing the block and adding its translated copy.
  const result = await ctx.openModal({
    id: 'translateSingleBlock',
    title: `Translate one block into ${formatLocaleWithCode(targetLocale)}`,
    width: 'm',
    parameters: {
      source,
      fromLocale: ctx.locale,
      toLocale: targetLocale,
      fieldId: ctx.field.id,
      recordContext: generateRecordContext(ctx.formValues, ctx.locale),
    },
  });
  if (!isFormBlock(result) || result.itemId !== undefined) return;

  // Write just the new slot. Existing target blocks keep their form state,
  // including their IDs, links and unsaved changes.
  await ctx.setFieldValue(
    `${fieldKey}.${targetLocale}.${target?.length ?? 0}`,
    result,
  );
  await ctx.notice(
    `Added one block to ${formatLocaleWithCode(targetLocale)}. Review it, then save the record.`,
  );
}
