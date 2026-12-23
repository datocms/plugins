import type { WidthValue } from '../types';

export const MIN_WIDTH = 1;
export const MAX_WIDTH = 10000;

export function isWidthValue(value: unknown): value is WidthValue {
  return (
    value === 'original' || (typeof value === 'number' && !Number.isNaN(value))
  );
}

export function isValidWidthNumber(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_WIDTH && value <= MAX_WIDTH;
}

/** The width in pixels: the original width for Original, when it is known */
export function resolveWidthValue(
  width: WidthValue,
  originalWidth?: number | null,
): number | null {
  if (width === 'original') {
    return originalWidth ?? null;
  }
  return width;
}
