import 'datocms-react-ui/styles.css';
import '../frame.css';
import type { Field, RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Canvas from 'datocms-react-ui/Canvas';
import FieldHint from 'datocms-react-ui/FieldHint';
import InputGroup from 'datocms-react-ui/InputGroup';
import { useEffect, useRef, useState } from 'react';
import { SyncIcon } from '../components/SyncIcon';
import { locateField, readPath } from '../lib/fieldLocation';
import { generateSlug } from '../lib/generateSlug';
import { readFieldParameters, readPluginParameters } from '../lib/parameters';
import s from './SlugEditor.module.css';

type Props = {
  ctx: RenderFieldExtensionCtx;
};

type SlugFieldValidators = {
  slug_title_field?: { title_field_id: string | null } | null;
};

/** Finds the title field that the slug's "Reference field" validation names. */
const useTitleField = (ctx: RenderFieldExtensionCtx): Field | undefined => {
  const { slug_title_field } = ctx.field.attributes
    .validators as SlugFieldValidators;
  const titleFieldId = slug_title_field?.title_field_id;
  const itemTypeId = ctx.field.relationships.item_type.data.id;
  const field = titleFieldId ? ctx.fields[titleFieldId] : undefined;
  const isMissing = Boolean(titleFieldId) && !field;
  const { loadItemTypeFields } = ctx;

  // biome-ignore lint/correctness/useExhaustiveDependencies: ctx methods change identity on every message
  useEffect(() => {
    if (isMissing) {
      loadItemTypeFields(itemTypeId);
    }
  }, [isMissing, itemTypeId]);

  return field;
};

const asText = (value: unknown) => (typeof value === 'string' ? value : '');

/** The default value of a field, for one locale if the field is localized. */
const defaultText = (field: Field, locale: string) => {
  const defaultValue = field.attributes.default_value;

  return asText(
    field.attributes.localized ? readPath(defaultValue, locale) : defaultValue,
  );
};

/** Slug editor that replaces the built-in one. */
export default function SlugEditor({ ctx }: Props) {
  const { fieldPath, formValues, field, disabled } = ctx;
  const { url_prefix, placeholder, shouldKeepNonLatin } = readFieldParameters(
    ctx.parameters,
  );
  const { customReplacements } = readPluginParameters(
    ctx.plugin.attributes.parameters,
  );
  const { locale, siblingPath } = locateField(
    fieldPath,
    field.attributes.localized,
    ctx.site.attributes.locales,
  );
  const titleField = useTitleField(ctx);
  const title = titleField
    ? asText(
        readPath(
          formValues,
          siblingPath(
            titleField.attributes.api_key,
            titleField.attributes.localized,
          ),
        ),
      )
    : '';
  const savedSlug = asText(readPath(formValues, fieldPath));
  const slugFor = (titleLocale: string) =>
    generateSlug({
      title,
      locale: titleLocale,
      validators: field.attributes.validators,
      shouldKeepNonLatin,
      customReplacements,
    });
  const generatedSlug = slugFor(locale);

  // While typing, the form's copy lags behind and would move the cursor.
  const [draft, setDraft] = useState<string | null>(null);

  const isNew = ctx.block ? !ctx.block.id : !ctx.item;
  // The frame remounts when the editor switches locale: a slug that doesn't
  // come from the title was typed by hand, so leave it alone. It can come from
  // the title with other rules: those of the locale that the content was copied
  // from, or those of the CMS, which makes the slug of a default title itself.
  const isManualRef = useRef<boolean | null>(null);

  if (isManualRef.current === null && titleField) {
    isManualRef.current =
      savedSlug !== '' &&
      title !== defaultText(titleField, locale) &&
      !ctx.site.attributes.locales.some(
        (titleLocale) => slugFor(titleLocale) === savedSlug,
      );
  }

  const shouldSync = isNew && !disabled && Boolean(titleField);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new title may change the slug
  useEffect(() => {
    if (shouldSync && !isManualRef.current && generatedSlug !== savedSlug) {
      ctx.setFieldValue(fieldPath, generatedSlug);
    }
  }, [shouldSync, generatedSlug]);

  const handleChange = (value: string | null) => {
    setDraft(value ?? '');
    isManualRef.current = Boolean(value);
    ctx.setFieldValue(fieldPath, value ?? '');
  };

  const handleRegenerate = () => {
    isManualRef.current = false;
    ctx.setFieldValue(fieldPath, generatedSlug);
  };

  const slug = draft ?? savedSlug;
  const hasNoAutomaticSlug =
    slug === '' && generatedSlug === '' && /\p{L}/u.test(title);

  return (
    <Canvas ctx={ctx}>
      {/* Same look as the built-in editor, which the kit doesn't export */}
      <InputGroup.Root ariaLabel={field.attributes.label}>
        <InputGroup.Addon>
          <label htmlFor="slug" className={s.prefix}>
            <bdi>{url_prefix || 'https://example.com/'}</bdi>
          </label>
        </InputGroup.Addon>
        <InputGroup.Input
          id="slug"
          ariaLabel={field.attributes.label}
          aria-describedby={hasNoAutomaticSlug ? 'no-slug' : undefined}
          placeholder={placeholder}
          value={slug}
          onChange={handleChange}
          onBlur={() => setDraft(null)}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
        />
        {titleField && !disabled && (
          <Button
            tone="ghost"
            size="micro"
            iconOnly
            icon={SyncIcon}
            label="Regenerate slug from title"
            className={s.regenerate}
            onClick={handleRegenerate}
          />
        )}
      </InputGroup.Root>
      {hasNoAutomaticSlug && !disabled && (
        <FieldHint
          id="no-slug"
          hint="This title can’t be turned into a slug. Type one instead."
        />
      )}
    </Canvas>
  );
}
