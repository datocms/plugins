import { ASPECT_RATIO_OPTIONS } from '../constants';
import type { WidthValue } from '../types';
import { resolveWidthValue } from './width';

/** The ratio of a preset or of a custom 'W:H' (or 'W/H'), else null */
export function parseAspectRatio(value: string): number | null {
  const preset = ASPECT_RATIO_OPTIONS.find((opt) => opt.value === value);
  if (preset) return preset.ratio;

  const match = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/);
  if (match) {
    const w = Number.parseFloat(match[1]);
    const h = Number.parseFloat(match[2]);
    if (w > 0 && h > 0) return w / h;
  }

  return null;
}

/** Whether the text is Original or a ratio that the plugin can crop to */
export function isValidAspectRatio(value: string): boolean {
  return value === 'original' || parseAspectRatio(value) !== null;
}

/**
 * The ratio that an image shows at: its own for Original (when its size is
 * known), else the ratio of the crop. Before 4.0, a custom ratio was stored
 * as 'custom' with its text apart.
 */
export function getEffectiveRatio(
  aspectRatio: string,
  customAspectRatio?: string,
  originalWidth?: number | null,
  originalHeight?: number | null,
): number | null {
  if (aspectRatio === 'original') {
    if (originalWidth && originalHeight && originalHeight > 0) {
      return originalWidth / originalHeight;
    }
    return null;
  }
  if (aspectRatio === 'custom') {
    return customAspectRatio ? parseAspectRatio(customAspectRatio) : null;
  }
  return parseAspectRatio(aspectRatio);
}

/** The height that the website requests for the image */
export function calculateOutputHeight(
  width: WidthValue,
  aspectRatio: string,
  customAspectRatio?: string,
  originalWidth?: number | null,
  originalHeight?: number | null,
): number {
  const ratio = getEffectiveRatio(
    aspectRatio,
    customAspectRatio,
    originalWidth,
    originalHeight,
  );
  const resolvedWidth = resolveWidthValue(width, originalWidth);
  if (resolvedWidth && ratio && ratio > 0) {
    return Math.round(resolvedWidth / ratio);
  }
  if (width === 'original' && originalHeight) {
    return originalHeight;
  }
  return resolvedWidth ?? 0;
}
