import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import { useCallback } from 'react';
import type { Format, MediaLayoutItem } from '../../types';
import { applyFormat } from '../../utils/formats';
import AssetItem, { AssetGrid } from '../AssetCard';

type Props = {
  ctx: RenderFieldExtensionCtx;
  item: MediaLayoutItem;
  formats: Format[];
  onSelectAsset: () => void;
  onClear: () => void;
};

/** The image of a single-image field, with its format in its caption */
export default function SingleAssetEditor({
  ctx,
  item,
  formats,
  onSelectAsset,
  onClear,
}: Props) {
  const save = useCallback(
    (next: MediaLayoutItem) =>
      ctx.setFieldValue(ctx.fieldPath, JSON.stringify(next)),
    [ctx],
  );

  const handlePickFormat = useCallback(
    (_index: number, format: Format) => save(applyFormat(item, format)),
    [item, save],
  );

  const handleEditMetadata = useCallback(async () => {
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
      save({
        ...item,
        alt: result.alt,
        title: result.title,
        focalPoint: result.focal_point,
      });
    }
  }, [ctx, item, save]);

  return (
    <AssetGrid single>
      <AssetItem
        ctx={ctx}
        item={item}
        index={0}
        formats={formats}
        disabled={ctx.disabled}
        onPickFormat={handlePickFormat}
        onRemove={onClear}
        onEditMetadata={handleEditMetadata}
        onReplace={onSelectAsset}
      />
    </AssetGrid>
  );
}
