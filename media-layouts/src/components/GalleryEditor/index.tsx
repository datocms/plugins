import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import EmptySlot from 'datocms-react-ui/EmptySlot';
import { useCallback } from 'react';
import { AddIcon } from '../../icons';
import type { Format, MediaLayoutItem, MultipleFieldValue } from '../../types';
import { applyFormat } from '../../utils/formats';
import AssetItem, { AssetGrid } from '../AssetCard';
import s from './styles.module.css';

type Props = {
  ctx: RenderFieldExtensionCtx;
  items: MultipleFieldValue;
  formats: Format[];
  onAddAsset: () => void;
};

/** The React key of an item */
function itemKey(item: MediaLayoutItem, index: number): string {
  return item._itemId ?? `${item.uploadId}-${index}`;
}

/**
 * The images of a gallery field: a grid of cards, each at its crop with its
 * format in its caption, then "Add images" (not in a read-only field). With
 * no images, the empty slot shows in the place of the grid.
 */
export default function GalleryEditor({
  ctx,
  items,
  formats,
  onAddAsset,
}: Props) {
  const save = useCallback(
    (next: MediaLayoutItem[]) =>
      ctx.setFieldValue(ctx.fieldPath, JSON.stringify(next)),
    [ctx],
  );

  const handlePickFormat = useCallback(
    (index: number, format: Format) => {
      const next = [...items];
      next[index] = applyFormat(items[index], format);
      save(next);
    },
    [items, save],
  );

  const handleRemove = useCallback(
    (index: number) => save(items.filter((_, i) => i !== index)),
    [items, save],
  );

  const handleEditMetadata = useCallback(
    async (index: number) => {
      const item = items[index];
      const result = await ctx.editUploadMetadata(
        {
          upload_id: item.uploadId,
          alt: item.alt,
          title: item.title,
          focal_point: item.focalPoint,
          custom_data: {},
          poster_time: null,
        },
        ctx.locale,
      );
      if (result) {
        const next = [...items];
        next[index] = {
          ...item,
          alt: result.alt,
          title: result.title,
          focalPoint: result.focal_point,
        };
        save(next);
      }
    },
    [items, ctx, save],
  );

  if (items.length === 0) {
    return (
      <EmptySlot
        message="No images yet"
        action={
          ctx.disabled
            ? undefined
            : { label: 'Add images', onClick: onAddAsset }
        }
      />
    );
  }

  return (
    <div className={s.editor}>
      <AssetGrid>
        {items.map((item, index) => (
          <AssetItem
            key={itemKey(item, index)}
            ctx={ctx}
            item={item}
            index={index}
            formats={formats}
            disabled={ctx.disabled}
            onPickFormat={handlePickFormat}
            onRemove={handleRemove}
            onEditMetadata={handleEditMetadata}
          />
        ))}
      </AssetGrid>
      {!ctx.disabled && (
        <div className={s.footer}>
          <Button icon={AddIcon} label="Add images" onClick={onAddAsset} />
        </div>
      )}
    </div>
  );
}
