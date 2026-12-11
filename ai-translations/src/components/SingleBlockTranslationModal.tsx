import type { RenderModalCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import SelectInput from 'datocms-react-ui/SelectInput';
import { useEffect, useRef, useState } from 'react';
import type { ctxParamsType } from '../entrypoints/Config/ConfigScreen';
import { formatLocaleLabel } from '../utils/localeUtils';
import {
  formatErrorForUser,
  normalizeProviderError,
} from '../utils/translation/ProviderErrors';
import {
  type FormBlock,
  isFormBlock,
} from '../utils/translation/singleBlockAction';
import { translateFieldValueDirect } from '../utils/translation/TranslateField';
import s from './TranslationConfirmModal.module.css';

type Parameters = {
  source: FormBlock[];
  fromLocale: string;
  toLocale: string;
  fieldId: string;
  recordContext: string;
};

export function isSingleBlockParams(
  params: Record<string, unknown>,
): params is Parameters {
  return (
    Array.isArray(params.source) &&
    params.source.length > 0 &&
    params.source.every(isFormBlock) &&
    typeof params.fromLocale === 'string' &&
    typeof params.toLocale === 'string' &&
    typeof params.recordContext === 'string' &&
    typeof params.fieldId === 'string'
  );
}

function blockLabel(
  ctx: RenderModalCtx,
  block: FormBlock,
  index: number,
  locale: string,
) {
  const model = ctx.itemTypes[block.itemTypeId];
  const titleId = model?.relationships.presentation_title_field.data?.id;
  const titleField = titleId && ctx.fields[titleId];
  const value = titleField ? block[titleField.attributes.api_key] : undefined;
  const title =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)[locale]
      : value;
  const label = `${index + 1}. ${model?.attributes.name ?? 'Block'}`;
  return typeof title === 'string' && title.trim()
    ? `${label} — ${title.trim()}`
    : label;
}

async function translateSelectedBlock(
  ctx: RenderModalCtx,
  settings: ctxParamsType,
  params: Parameters,
  index: number,
  signal: AbortSignal,
): Promise<FormBlock> {
  if (!ctx.currentUserAccessToken) {
    throw new Error(
      'Allow access to the current user’s API token in the plugin settings to translate blocks.',
    );
  }
  const result = await translateFieldValueDirect(
    [params.source[index]],
    settings,
    params.toLocale,
    params.fromLocale,
    'rich_text',
    ctx.currentUserAccessToken,
    params.fieldId,
    ctx.environment,
    { abortSignal: signal },
    params.recordContext,
    undefined,
    ctx.cmaBaseUrl,
  );
  if (
    !Array.isArray(result) ||
    result.length !== 1 ||
    !isFormBlock(result[0]) ||
    result[0].itemId !== undefined
  ) {
    throw new Error('The translation did not return a new block.');
  }
  return result[0];
}

export default function SingleBlockTranslationModal({
  ctx,
  params,
  settings,
}: {
  ctx: RenderModalCtx;
  params: Parameters;
  settings: ctxParamsType;
}) {
  const { source, fromLocale, toLocale } = params;
  const [selection, setSelection] = useState<string | null>(
    source.length === 1 ? '0' : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function translate() {
    if (selection === null || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const block = await translateSelectedBlock(
        ctx,
        settings,
        params,
        Number(selection),
        controller.signal,
      );
      if (!controller.signal.aborted) await ctx.resolve(block);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          formatErrorForUser(
            normalizeProviderError(cause, settings.vendor ?? 'openai'),
          ),
        );
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <>
      <FieldWrapper
        label={`Block in ${formatLocaleLabel(fromLocale)}`}
        hint={`The translation will be added to the end of the field in ${formatLocaleLabel(toLocale)}.`}
        error={error}
      >
        <SelectInput
          name="sourceBlock"
          placeholder="Choose a block"
          clearable={false}
          options={source.map((block, index) => ({
            value: String(index),
            label: blockLabel(ctx, block, index, fromLocale),
          }))}
          value={selection}
          onChange={setSelection}
          disabled={busy}
        />
      </FieldWrapper>
      <div className={s.actions}>
        <Button
          tone="ghost"
          label="Cancel"
          className={s.cancel}
          onClick={() => {
            request.current?.abort();
            return ctx.resolve(null);
          }}
        />
        <Button
          tone="primary"
          label="Translate and append"
          disabled={selection === null}
          onClick={translate}
        />
      </div>
    </>
  );
}
