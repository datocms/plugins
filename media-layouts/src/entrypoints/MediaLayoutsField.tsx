import type { RenderFieldExtensionCtx, Upload } from 'datocms-plugin-sdk';
import EmptySlot from 'datocms-react-ui/EmptySlot';
import { useCallback, useMemo } from 'react';
import GalleryEditor from '../components/GalleryEditor';
import LegacyLayout from '../components/LegacyLayout';
import SingleAssetEditor from '../components/SingleAssetEditor';
import type {
  Format,
  LegacyLayoutValue,
  MediaLayoutItem,
  MultipleFieldValue,
} from '../types';
import { calculateOutputHeight } from '../utils/aspectRatio';
import {
  normalizeFieldParams,
  normalizeGlobalParams,
} from '../utils/fieldParams';
import { fieldFormats } from '../utils/formats';

type Props = {
  ctx: RenderFieldExtensionCtx;
};

function getValueAtPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(/[.[\]]+/).filter(Boolean);
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** The stored JSON of the field (a string), parsed; null when it isn't JSON */
function parseValue(raw: unknown): unknown {
  if (!raw) return null;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isLegacyLayoutValue(value: unknown): value is LegacyLayoutValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const raw = value as Record<string, unknown>;
  return (
    !!raw.layout &&
    typeof raw.layout === 'object' &&
    Array.isArray((raw.layout as Record<string, unknown>).slots) &&
    Array.isArray(raw.assignments)
  );
}

/** A new image, with the first format of the field (or none) */
function createItem(
  upload: Upload,
  format: Format | null,
  locale: string,
): MediaLayoutItem {
  const attrs = upload.attributes;
  // `default_field_metadata` is field-keyed (`{ alt: { en } }`): the locale
  // sits under each metadata field, and `focal_point` isn't localized.
  const metadata = attrs.default_field_metadata;
  const originalWidth = attrs.width ?? null;
  const originalHeight = attrs.height ?? null;
  const aspectRatio = format?.aspectRatio ?? 'original';
  const width = format?.width ?? 'original';

  return {
    _itemId: `${upload.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    uploadId: upload.id,
    url: attrs.url,
    filename: attrs.filename,
    format: attrs.format ?? null,
    size: attrs.size,
    alt: metadata.alt[locale] ?? null,
    title: metadata.title[locale] ?? null,
    focalPoint: metadata.focal_point ?? null,
    formatName: format?.name ?? null,
    aspectRatio,
    width,
    height: calculateOutputHeight(
      width,
      aspectRatio,
      undefined,
      originalWidth,
      originalHeight,
    ),
    originalWidth,
    originalHeight,
  };
}

export default function MediaLayoutsField({ ctx }: Props) {
  const fieldParams = normalizeFieldParams(ctx.parameters);
  const { formats: allFormats } = normalizeGlobalParams(
    ctx.plugin.attributes.parameters,
  );
  const formats = useMemo(
    () => fieldFormats(allFormats, fieldParams.formats),
    [allFormats, fieldParams.formats],
  );
  const firstFormat = formats[0] ?? null;
  const value = parseValue(getValueAtPath(ctx.formValues, ctx.fieldPath));
  const isMultiple = fieldParams.mode === 'multiple';

  const handleAddImages = useCallback(async () => {
    const result = await ctx.selectUpload({ multiple: true });
    if (!result) return;
    const existing = Array.isArray(value) ? (value as MultipleFieldValue) : [];
    const added = result.map((upload) =>
      createItem(upload, firstFormat, ctx.locale),
    );
    ctx.setFieldValue(ctx.fieldPath, JSON.stringify([...existing, ...added]));
  }, [ctx, value, firstFormat]);

  const handleSelectImage = useCallback(async () => {
    const result = await ctx.selectUpload({ multiple: false });
    if (!result) return;
    // A replaced image keeps the format of the one it replaces
    const previous =
      value && typeof value === 'object' && !Array.isArray(value)
        ? (value as MediaLayoutItem)
        : null;
    const keep =
      previous?.formatName &&
      formats.find((format) => format.name === previous.formatName);
    ctx.setFieldValue(
      ctx.fieldPath,
      JSON.stringify(createItem(result, keep || firstFormat, ctx.locale)),
    );
  }, [ctx, value, formats, firstFormat]);

  const handleClear = useCallback(() => {
    ctx.setFieldValue(ctx.fieldPath, null);
  }, [ctx]);

  // A value from the Layout mode of the plugin, before 4.0
  if (isLegacyLayoutValue(value)) {
    return <LegacyLayout ctx={ctx} value={value} />;
  }

  if (isMultiple) {
    return (
      <GalleryEditor
        ctx={ctx}
        items={Array.isArray(value) ? (value as MultipleFieldValue) : []}
        formats={formats}
        onAddAsset={handleAddImages}
      />
    );
  }

  // A read-only field can't get an image: the slot shows only its message
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return (
      <EmptySlot
        message="No image yet"
        action={
          ctx.disabled
            ? undefined
            : { label: 'Add image', onClick: handleSelectImage }
        }
      />
    );
  }

  return (
    <SingleAssetEditor
      ctx={ctx}
      item={value as MediaLayoutItem}
      formats={formats}
      onSelectAsset={handleSelectImage}
      onClear={handleClear}
    />
  );
}
