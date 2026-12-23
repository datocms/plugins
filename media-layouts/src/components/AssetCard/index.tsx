import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import { memo, type ReactNode } from 'react';
import { useUploadData } from '../../hooks/useUploadData';
import { EditIcon, ReplaceIcon } from '../../icons';
import type { Format, MediaLayoutItem, Upload } from '../../types';
import { getEffectiveRatio } from '../../utils/aspectRatio';
import { assetTitle } from '../../utils/options';
import { assetLoadState, resolveFormat } from '../../utils/upload';
import {
  AssetUploadCard,
  FailedAsset,
  LoadingAsset,
  useMediaCardMenus,
} from '../AssetMedia';
import FormatMenu from '../FormatMenu';
import s from './styles.module.css';

/**
 * The images of a field: a grid of columns of the same width, as in the
 * gallery of the CMS. A single image takes the first two columns.
 */
export function AssetGrid({
  single = false,
  children,
}: {
  single?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={s.grid} data-single={single || undefined}>
      {children}
    </div>
  );
}

export type AssetItemProps = {
  ctx: RenderFieldExtensionCtx;
  item: MediaLayoutItem;
  /** The position of the item in the value of the field */
  index: number;
  formats: Format[];
  /** The field is read-only: the menu is text and the actions are hidden */
  disabled: boolean;
  onPickFormat: (index: number, format: Format) => void;
  onRemove: (index: number) => void;
  onEditMetadata: (index: number) => void;
  /** Single image only: picks another image in the place of this one */
  onReplace?: () => void;
};

type ResolvedCardData = {
  url: string;
  filename: string;
  format: string | null;
  originalWidth: number | null;
  originalHeight: number | null;
};

function resolveCardData(
  item: MediaLayoutItem,
  upload: Upload | null,
): ResolvedCardData {
  const url = item.url || upload?.attributes.url || '';
  const filename = item.filename || upload?.attributes.filename || '';
  const format = resolveFormat({
    format: item.format ?? upload?.attributes.format ?? null,
    url,
    filename,
  });
  const originalWidth = item.originalWidth ?? upload?.attributes.width ?? null;
  const originalHeight =
    item.originalHeight ?? upload?.attributes.height ?? null;
  return { url, filename, format, originalWidth, originalHeight };
}

/**
 * The item misses data that only the upload has: its URL, name or format,
 * or the original size that an Original width or aspect ratio needs.
 */
function needsUploadFetch(item: MediaLayoutItem): boolean {
  const baseFormat = resolveFormat({
    format: item.format,
    url: item.url,
    filename: item.filename,
  });
  const needsOriginalWidth =
    item.width === 'original' || item.aspectRatio === 'original';
  const needsOriginalHeight = item.aspectRatio === 'original';
  return (
    !item.url ||
    !item.filename ||
    !baseFormat ||
    (needsOriginalWidth && !item.originalWidth) ||
    (needsOriginalHeight && !item.originalHeight)
  );
}

/**
 * One image of the field: its card at its crop, with the format menu in its
 * caption. Replace (single image) and Edit metadata are on the media, Remove
 * in the "⋮". While its upload loads (or when it fails), the state takes
 * the place of the card.
 */
function AssetItem({
  ctx,
  item,
  index,
  formats,
  disabled,
  onPickFormat,
  onRemove,
  onEditMetadata,
  onReplace,
}: AssetItemProps) {
  const needsFetch = needsUploadFetch(item);
  const { upload, error } = useUploadData(ctx, item.uploadId, !needsFetch);
  const state = assetLoadState({
    needsFetch,
    url: item.url,
    uploadId: item.uploadId,
    upload,
    error,
  });
  const handleRemove = () => onRemove(index);
  const editMetadata = {
    label: 'Edit metadata',
    icon: EditIcon,
    onClick: () => onEditMetadata(index),
  };
  const menus = useMediaCardMenus(
    onReplace
      ? [
          { label: 'Replace', icon: ReplaceIcon, onClick: onReplace },
          editMetadata,
        ]
      : [editMetadata],
    handleRemove,
  );

  if (state === 'loading') {
    return <LoadingAsset />;
  }
  if (state === 'failed') {
    return (
      <FailedAsset
        filename={item.filename}
        disabled={disabled}
        onRemove={handleRemove}
      />
    );
  }

  const data = resolveCardData(item, upload);
  // The caption names the image as the gallery of the CMS does: its
  // alternate text or title, else its file name
  const caption =
    item.alt?.trim() ||
    item.title?.trim() ||
    assetTitle({ filename: data.filename, uploadId: item.uploadId });

  return (
    <AssetUploadCard
      uploadId={item.uploadId}
      url={data.url}
      format={data.format}
      ratio={getEffectiveRatio(
        item.aspectRatio,
        item.customAspectRatio,
        data.originalWidth,
        data.originalHeight,
      )}
      focalPoint={item.focalPoint}
      caption={caption}
      captionAction={
        <FormatMenu
          item={item}
          formats={formats}
          disabled={disabled}
          onPick={(format) => onPickFormat(index, format)}
        />
      }
      disabled={disabled}
      actions={menus.actions}
      options={menus.options}
    />
  );
}

export default memo(AssetItem);
