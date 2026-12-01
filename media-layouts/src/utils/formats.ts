import { ASPECT_RATIO_OPTIONS } from '../constants';
import type { Format, MediaLayoutItem, WidthValue } from '../types';
import { calculateOutputHeight, parseAspectRatio } from './aspectRatio';

/**
 * The formats that editors can pick in a field: the ones it names, in its
 * order, or all of them when it names none. A name that the plugin
 * settings no longer have is skipped.
 */
export function fieldFormats(all: Format[], names: string[]): Format[] {
  if (names.length === 0) return all;
  return names.flatMap((name) => {
    const format = all.find((candidate) => candidate.name === name);
    return format ? [format] : [];
  });
}

/** An aspect ratio as stored before 4.0: 'custom' kept its text apart */
function storedRatio(
  item: Pick<MediaLayoutItem, 'aspectRatio' | 'customAspectRatio'>,
) {
  return item.aspectRatio === 'custom'
    ? (item.customAspectRatio ?? '')
    : item.aspectRatio;
}

function sameRatio(a: string, b: string): boolean {
  if (a === b) return true;
  const ra = parseAspectRatio(a);
  const rb = parseAspectRatio(b);
  return ra !== null && rb !== null && Math.abs(ra - rb) < 0.0001;
}

/**
 * The format of an image: the one it names, else (for an image from before
 * 4.0) the first one with its crop and width. Null when none matches.
 */
export function matchFormat(
  item: MediaLayoutItem,
  formats: Format[],
): Format | null {
  if (item.formatName) {
    const named = formats.find((format) => format.name === item.formatName);
    if (named) return named;
  }
  const ratio = storedRatio(item);
  return (
    formats.find(
      (format) =>
        sameRatio(format.aspectRatio, ratio) && format.width === item.width,
    ) ?? null
  );
}

/** '16:9', 'No crop', or the custom text */
export function ratioLabel(aspectRatio: string): string {
  if (aspectRatio === 'original') return 'No crop';
  const preset = ASPECT_RATIO_OPTIONS.find((opt) => opt.value === aspectRatio);
  return preset?.label ?? aspectRatio;
}

/**
 * The crop and the size of a format, as the menus show it next to its
 * name: '21:9 · 1920 × 823', 'No crop · 800 wide', '16:9 · original width',
 * 'No crop, original size'
 */
export function describeSize(aspectRatio: string, width: WidthValue): string {
  const ratio = parseAspectRatio(aspectRatio);
  if (aspectRatio === 'original') {
    return width === 'original'
      ? 'No crop, original size'
      : `No crop · ${width} wide`;
  }
  if (width === 'original' || !ratio) {
    return `${ratioLabel(aspectRatio)} · original width`;
  }
  return `${ratioLabel(aspectRatio)} · ${width} × ${Math.round(width / ratio)}`;
}

/** The crop and size of an image that matches no format */
export function describeItemSize(item: MediaLayoutItem): string {
  return describeSize(storedRatio(item) || 'original', item.width);
}

/** The image with the crop and the size of the format */
export function applyFormat(
  item: MediaLayoutItem,
  format: Format,
): MediaLayoutItem {
  const { customAspectRatio: _legacy, ...rest } = item;
  return {
    ...rest,
    formatName: format.name,
    aspectRatio: format.aspectRatio,
    width: format.width,
    height: calculateOutputHeight(
      format.width,
      format.aspectRatio,
      undefined,
      item.originalWidth,
      item.originalHeight,
    ),
  };
}
