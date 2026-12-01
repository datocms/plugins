import type { RenderManualFieldExtensionConfigScreenCtx } from 'datocms-plugin-sdk';
import Callout from 'datocms-react-ui/Callout';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import RadioGroupInput from 'datocms-react-ui/RadioGroupInput';
import SelectInput from 'datocms-react-ui/SelectInput';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MODE_OPTIONS } from '../constants';
import type { FieldMode, FieldParams, ValidFieldParams } from '../types';
import {
  normalizeFieldParams,
  normalizeGlobalParams,
} from '../utils/fieldParams';
import { describeSize } from '../utils/formats';
import s from './FieldConfigScreen.module.css';

type Props = {
  ctx: RenderManualFieldExtensionConfigScreenCtx;
};

type FormatOption = { value: string; label: string; size?: string };

function toParameters(mode: FieldMode, formats: string[]): FieldParams {
  return { paramsVersion: '3', mode, formats };
}

/**
 * The settings of a field: one image or several, and the formats that its
 * editors can pick. A field from before 4.0 shows its mode, with every
 * format; one that was in Layout mode shows a note and no mode.
 */
export default function FieldConfigScreen({ ctx }: Props) {
  const stored = ctx.parameters as Record<string, unknown>;
  const [values, setValues] = useState<ValidFieldParams>(() =>
    normalizeFieldParams(stored),
  );
  const wasLayout = stored.mode === 'layout';
  const { formats: allFormats } = normalizeGlobalParams(
    ctx.plugin.attributes.parameters,
  );

  // A new field stores nothing yet, while the screen shows One image
  // checked: the screen stores what it shows, once, when it opens
  const storedOnOpen = useRef(false);
  useEffect(() => {
    if (storedOnOpen.current) return;
    storedOnOpen.current = true;
    if (values.mode && stored.paramsVersion !== '3') {
      ctx.setParameters(toParameters(values.mode, values.formats));
    }
  }, [ctx, stored, values]);

  const update = (next: ValidFieldParams) => {
    setValues(next);
    if (next.mode) ctx.setParameters(toParameters(next.mode, next.formats));
  };

  // A format that the plugin settings no longer have stays in the value,
  // with its name, until the user removes it
  const options = useMemo<FormatOption[]>(
    () =>
      allFormats.map((format) => ({
        value: format.name,
        label: format.name,
        size: describeSize(format.aspectRatio, format.width),
      })),
    [allFormats],
  );

  const errors = ctx.errors as Partial<Record<string, string>>;

  return (
    <>
      {wasLayout && (
        <Callout tone="warning" className={s.note}>
          This field uses a layout, which Media Layouts no longer supports.
          Records keep their images, read-only. Pick how many images the field
          takes from now on.
        </Callout>
      )}
      <FieldWrapper label="Images" required error={errors.mode}>
        <RadioGroupInput<FieldMode>
          options={MODE_OPTIONS}
          value={values.mode}
          onChange={(mode) => {
            if (mode) update({ ...values, mode });
          }}
        />
      </FieldWrapper>
      <FieldWrapper
        label="Formats"
        error={errors.formats}
        hint={
          allFormats.length === 0
            ? 'Add formats in the plugin settings first.'
            : 'Leave it empty to offer every format. New images get the first one.'
        }
      >
        <SelectInput
          multiple
          value={values.formats}
          options={options}
          placeholder="All formats"
          // The menu shows the crop and the size of each format; a picked
          // format shows its name alone
          formatOptionLabel={(option: FormatOption, { context }) =>
            context === 'menu' && option.size ? (
              <span className={s.option}>
                {option.label}
                <span className={s.size}>{option.size}</span>
              </span>
            ) : (
              option.label
            )
          }
          onChange={(formats) => update({ ...values, formats: formats ?? [] })}
          acceptValueNotIncludedInOptions={(name: string): FormatOption => ({
            value: name,
            label: name,
          })}
        />
      </FieldWrapper>
    </>
  );
}
