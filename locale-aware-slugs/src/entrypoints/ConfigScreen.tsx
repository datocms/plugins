import 'datocms-react-ui/styles.css';
import '../frame.css';
import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Canvas from 'datocms-react-ui/Canvas';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import SelectInput from 'datocms-react-ui/SelectInput';
import TableList, { type TableListColumn } from 'datocms-react-ui/TableList';
import { useMemo, useState } from 'react';
import {
  type LocalizedReplacement,
  readPluginParameters,
} from '../lib/parameters';
import s from './ConfigScreen.module.css';

type Props = {
  ctx: RenderConfigScreenCtx;
};

const newItem = (): LocalizedReplacement => ({
  find: '',
  replaceWith: '',
  locales: [],
});

/** Plugin settings: the custom replacements that all the fields share. */
export default function ConfigScreen({ ctx }: Props) {
  const [replacements, setReplacements] = useState(
    () =>
      readPluginParameters(ctx.plugin.attributes.parameters).customReplacements,
  );
  const [isSaving, setIsSaving] = useState(false);
  const { locales } = ctx.site.attributes;
  const uiLocale = ctx.ui.locale;
  const canEdit = ctx.currentRole.attributes.can_edit_schema;

  const localeOptions = useMemo(() => {
    const names = new Intl.DisplayNames(uiLocale, { type: 'language' });

    return locales.map((code) => ({
      value: code,
      label: names.of(code.replaceAll('_', '-')) ?? code,
    }));
  }, [locales, uiLocale]);

  const columns = useMemo<TableListColumn<LocalizedReplacement>[]>(
    () => [
      { id: 'find', field: 'find', label: 'Find', grow: 3, code: true },
      {
        id: 'replaceWith',
        field: 'replaceWith',
        label: 'Replace with',
        grow: 3,
        code: true,
      },
      {
        id: 'locales',
        field: 'locales',
        label: 'Languages',
        grow: 6,
        render: ({
          index,
          value,
          onChange,
          onBlur,
          inputProps: { className: _, ...inputProps },
        }) => (
          <SelectInput
            {...inputProps}
            multiple
            name={`locales-${index}`}
            value={value as string[]}
            onChange={(codes) => onChange(codes ?? [])}
            onBlur={onBlur}
            options={localeOptions}
            placeholder="All languages"
            // Each chip has its own cross, and the cell is narrow
            clearable={false}
            // Makes the frame grow for the menu instead of squeezing it
            minMenuHeight={300}
            variant="embedded"
            classNamePrefix="TableList__select"
          />
        ),
      },
    ],
    [localeOptions],
  );

  const handleSave = async () => {
    setIsSaving(true);

    try {
      const customReplacements = replacements
        .filter(({ find }) => find)
        .map(({ find, replaceWith, locales: codes }) => ({
          find,
          replaceWith: replaceWith ?? '',
          locales: codes,
        }));
      await ctx.updatePluginParameters({ customReplacements });
      setReplacements(customReplacements);
      ctx.notice('Settings saved');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Canvas ctx={ctx}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
      >
        <FieldWrapper
          label="Custom replacements"
          hint="Use your own spelling for names and terms, such as Müller → muller. These override the built-in language rules. Case is ignored."
        >
          <div className={s.replacements}>
            <TableList<LocalizedReplacement>
              value={replacements}
              onChange={setReplacements}
              columns={columns}
              emptyMessage="No custom replacements yet"
              add={{ label: 'Add replacement', newItem }}
              disabled={!canEdit}
            />
          </div>
        </FieldWrapper>
        <Button
          tone="primary"
          submit
          label="Save settings"
          busy={isSaving}
          disabled={
            canEdit
              ? undefined
              : { reason: 'Your role can’t change plugin settings' }
          }
        />
      </form>
    </Canvas>
  );
}
