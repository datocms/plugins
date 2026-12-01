import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import SelectInput from 'datocms-react-ui/SelectInput';
import TableList, {
  type TableListChange,
  type TableListColumn,
  type TableListRowTouched,
} from 'datocms-react-ui/TableList';
import { type FormEvent, useMemo, useState } from 'react';
import { ASPECT_RATIO_OPTIONS } from '../constants';
import type { Format } from '../types';
import { isValidAspectRatio } from '../utils/aspectRatio';
import { normalizeGlobalParams } from '../utils/fieldParams';
import { MAX_WIDTH, MIN_WIDTH } from '../utils/width';

type Props = {
  ctx: RenderConfigScreenCtx;
};

type FormatRow = {
  name: string | null;
  aspectRatio: string | null;
  width: string | null;
};

const RATIO_OPTIONS = ASPECT_RATIO_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

function formatToRow(format: Format): FormatRow {
  return {
    name: format.name,
    aspectRatio: format.aspectRatio,
    width: format.width === 'original' ? '' : String(format.width),
  };
}

const newRow = (): FormatRow => ({ name: '', aspectRatio: '16:9', width: '' });

/** An empty width is the original width of the image */
function parseWidth(text: string): number | 'original' | null {
  const trimmed = text.trim();
  if (!trimmed) return 'original';
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < MIN_WIDTH || parsed > MAX_WIDTH) {
    return null;
  }
  return parsed;
}

/**
 * The errors of a row. A name that an earlier row already has is an error:
 * images refer to their format by its name.
 */
function validateRow(row: FormatRow, index: number, rows: FormatRow[]) {
  const name = (row.name ?? '').trim();
  const taken = rows
    .slice(0, index)
    .some((other) => (other.name ?? '').trim() === name);
  let nameError: string | undefined;
  if (!name) nameError = 'Enter a name';
  else if (taken) nameError = 'Enter a name that no other format has';
  return {
    name: nameError,
    aspectRatio: isValidAspectRatio(row.aspectRatio ?? '')
      ? undefined
      : 'Enter the ratio as width:height, like 2.35:1',
    width:
      parseWidth(row.width ?? '') === null
        ? `Enter a width from ${MIN_WIDTH} to ${MAX_WIDTH}, or leave it empty`
        : undefined,
  };
}

/** The format of a row, or null while the row is not valid */
function parseRow(row: FormatRow): Format | null {
  const name = (row.name ?? '').trim();
  const aspectRatio = (row.aspectRatio ?? '').trim();
  const width = parseWidth(row.width ?? '');
  if (!name || !isValidAspectRatio(aspectRatio) || width === null) return null;
  return { name, aspectRatio, width };
}

function sameFormats(a: (Format | null)[], b: Format[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (format, i) =>
        format?.name === b[i].name &&
        format?.aspectRatio === b[i].aspectRatio &&
        format?.width === b[i].width,
    )
  );
}

/** Why Save is off, if it is */
function saveDisabledReason(dirty: boolean, invalid: boolean) {
  if (invalid)
    return {
      reason: 'Give each format a name of its own, a crop and a width.',
    };
  if (!dirty) return { reason: 'There are no changes to save.' };
  return undefined;
}

/**
 * The plugin settings: the formats that editors pick for their images, each
 * a name, a crop and an output width. The host draws the "Plugin settings"
 * title above the frame, so the list starts it.
 */
export default function ConfigScreen({ ctx }: Props) {
  const saved = useMemo(
    () => normalizeGlobalParams(ctx.plugin.attributes.parameters).formats,
    [ctx.plugin.attributes.parameters],
  );
  const [rows, setRows] = useState<FormatRow[]>(() => saved.map(formatToRow));
  const [saving, setSaving] = useState(false);
  // The cells that the user left: their errors show (an empty new row has
  // no error until then)
  const [touched, setTouched] = useState<(TableListRowTouched | undefined)[]>(
    [],
  );

  const columns = useMemo<TableListColumn<FormatRow>[]>(
    () => [
      { id: 'name', field: 'name', label: 'Name', grow: 2 },
      {
        id: 'aspectRatio',
        field: 'aspectRatio',
        label: 'Crop',
        // The class of the cell input is for a text input: the select does
        // not take it
        render: ({
          index,
          value,
          onChange,
          onBlur,
          inputProps: { className: _, ...inputProps },
        }) => (
          <SelectInput
            {...inputProps}
            name={`aspectRatio-${index}`}
            value={(value as string) || null}
            onChange={onChange}
            onBlur={onBlur}
            options={RATIO_OPTIONS}
            clearable={false}
            variant="embedded"
            classNamePrefix="TableList__select"
            // The frame ends under the list: the menu of a low row opens
            // upward, or its options would be cut off
            menuPlacement="auto"
            // A custom ratio, like 2.35:1, that the user typed
            acceptValueNotIncludedInOptions={(custom: string) => ({
              value: custom,
              label: custom,
            })}
            creatable={{
              onCreate: (text) => onChange(text.trim()),
              formatLabel: (text) => `Use “${text}”`,
            }}
          />
        ),
      },
      {
        id: 'width',
        field: 'width',
        label: 'Width in px',
        render: ({ value, onChange, onBlur, inputProps }) => (
          <input
            {...inputProps}
            type="text"
            inputMode="numeric"
            placeholder="Original"
            value={(value as string) ?? ''}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
          />
        ),
      },
    ],
    [],
  );

  const errors = rows.map(validateRow);
  const formats = rows.map(parseRow);
  const invalid = errors.some(
    (error) => error.name || error.aspectRatio || error.width,
  );
  const dirty = !sameFormats(formats, saved);

  const handleChange = (nextRows: FormatRow[], change: TableListChange) => {
    setRows(nextRows);
    if (change.type === 'remove') {
      setTouched((current) => current.filter((_, i) => i !== change.index));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dirty || invalid || saving) return;
    setSaving(true);
    try {
      await ctx.updatePluginParameters({
        paramsVersion: '2',
        formats: formats.flatMap((format) => (format ? [format] : [])),
      });
      ctx.notice('Settings saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <FieldWrapper
        label="Formats"
        hint="Editors pick one format for each image. An empty width keeps the width of the image."
      >
        <TableList<FormatRow>
          value={rows}
          onChange={handleChange}
          errors={errors}
          touched={touched}
          onCellBlur={({ index, field }) =>
            setTouched((current) => {
              const next = [...current];
              const row = next[index];
              next[index] = {
                ...(typeof row === 'object' ? row : {}),
                [field]: true,
              };
              return next;
            })
          }
          columns={columns}
          emptyMessage="No formats yet"
          add={{ label: 'Add format', newItem: newRow }}
        />
      </FieldWrapper>
      <Button
        submit
        tone="primary"
        label="Save"
        busy={saving}
        disabled={saveDisabledReason(dirty, invalid)}
      />
    </form>
  );
}
