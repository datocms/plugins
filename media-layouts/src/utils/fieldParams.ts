import { DEFAULT_FORMATS } from '../constants';
import type { Format, GlobalParams, ValidFieldParams } from '../types';
import { isValidAspectRatio } from './aspectRatio';
import { isValidWidthNumber } from './width';

function isFormat(value: unknown): value is Format {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Record<string, unknown>;
  return (
    typeof raw.name === 'string' &&
    raw.name.trim() !== '' &&
    typeof raw.aspectRatio === 'string' &&
    isValidAspectRatio(raw.aspectRatio) &&
    (raw.width === 'original' ||
      (typeof raw.width === 'number' && isValidWidthNumber(raw.width)))
  );
}

/** The valid formats of a stored list, without a second format of a name */
export function normalizeFormats(value: unknown): Format[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const formats: Format[] = [];
  for (const entry of value) {
    if (!isFormat(entry)) continue;
    const name = entry.name.trim();
    if (seen.has(name)) continue;
    seen.add(name);
    formats.push({ name, aspectRatio: entry.aspectRatio, width: entry.width });
  }
  return formats;
}

export function isValidGlobalParams(
  params: Record<string, unknown>,
): params is GlobalParams {
  return (
    !!params &&
    params.paramsVersion === '2' &&
    Array.isArray(params.formats) &&
    normalizeFormats(params.formats).length === params.formats.length
  );
}

/**
 * The plugin settings. An installation from before 4.0 (with default
 * sizes and width presets, and no formats) gets the default formats.
 */
export function normalizeGlobalParams(
  params: Record<string, unknown> | undefined,
): GlobalParams {
  if (params && Array.isArray(params.formats)) {
    return { paramsVersion: '2', formats: normalizeFormats(params.formats) };
  }
  return { paramsVersion: '2', formats: DEFAULT_FORMATS };
}

/**
 * The settings of a field, from any version. A field that was in Layout
 * mode before 4.0 has no mode until the developer picks one.
 */
export function normalizeFieldParams(
  params: Record<string, unknown> | undefined,
): ValidFieldParams {
  const raw = params ?? {};
  let mode: ValidFieldParams['mode'] = 'single';
  if (raw.mode === 'multiple') mode = 'multiple';
  if (raw.mode === 'layout') mode = null;
  const formats = Array.isArray(raw.formats)
    ? raw.formats.filter(
        (name): name is string => typeof name === 'string' && name !== '',
      )
    : [];
  return { mode, formats };
}
