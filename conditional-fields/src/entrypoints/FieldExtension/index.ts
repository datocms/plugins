import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import get from 'lodash-es/get';
import {
  isBooleanTriggerParameters,
  isScalarTriggerParameters,
  isValidParameters,
  type ValidManualExtensionParameters,
} from '../../types';
import { isDefined } from '../../utils/isDefined';

function shouldShow(
  params: ValidManualExtensionParameters,
  value: unknown,
): boolean {
  if (isScalarTriggerParameters(params)) {
    return params.showWhenValues.includes(String(value ?? ''));
  }
  if (isBooleanTriggerParameters(params)) {
    return params.invert ? !value : !!value;
  }
  return false;
}

type ToggleFieldArgs = {
  ctx: RenderFieldExtensionCtx;
  targetFieldLocalized: boolean;
  sourceFieldLocalized: boolean;
  targetPath: string;
  show: boolean;
};

function toggleSingleField({
  ctx,
  targetFieldLocalized,
  sourceFieldLocalized,
  targetPath,
  show,
}: ToggleFieldArgs) {
  if (sourceFieldLocalized) {
    if (targetFieldLocalized) {
      ctx.toggleField(`${targetPath}.${ctx.locale}`, show);
    }
  } else if (targetFieldLocalized) {
    for (const locale of ctx.site.attributes.locales) {
      ctx.toggleField(`${targetPath}.${locale}`, show);
    }
  } else {
    ctx.toggleField(targetPath, show);
  }
}

/**
 * Shows or hides the target fields of the addon, from the current value of
 * its field. The SDK calls the render hook at every change of the record, and
 * the addon draws nothing, so this is plain code: a record form opens one
 * frame per field that has the addon, and none of them has to load React and
 * the UI kit to call `toggleField`.
 */
export function toggleTargetFields(ctx: RenderFieldExtensionCtx): void {
  const params = ctx.parameters;

  if (!isValidParameters(params)) {
    return;
  }

  const sourceField = ctx.field;
  const modelFields = Object.values(ctx.fields)
    .filter(isDefined)
    .filter(
      (field) =>
        field.relationships.item_type.data.id ===
        sourceField.relationships.item_type.data.id,
    );
  const show = shouldShow(params, get(ctx.formValues, ctx.fieldPath));

  for (const targetFieldApiKey of params.targetFieldsApiKey) {
    const targetField = modelFields.find(
      (field) => field.attributes.api_key === targetFieldApiKey,
    );

    if (!targetField) {
      console.error(
        `Plugin error: The field "${targetFieldApiKey}" does not exist`,
      );
      continue;
    }

    const targetPath = ctx.parentField
      ? `${ctx.fieldPath.replace(/.[^.]*$/, '')}.${
          targetField.attributes.api_key
        }`
      : targetField.attributes.api_key;

    toggleSingleField({
      ctx,
      targetFieldLocalized: targetField.attributes.localized,
      sourceFieldLocalized: sourceField.attributes.localized,
      targetPath,
      show,
    });
  }
}
