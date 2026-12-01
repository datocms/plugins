import type { AspectRatioOption, Format } from './types';

export const ASPECT_RATIO_OPTIONS: AspectRatioOption[] = [
  { value: 'original', label: 'Original', ratio: null },
  // From the widest to the tallest
  { value: '21:9', label: '21:9', ratio: 21 / 9 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
  { value: '3:2', label: '3:2', ratio: 3 / 2 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '1:1', label: '1:1', ratio: 1 },
  { value: '3:4', label: '3:4', ratio: 3 / 4 },
  { value: '2:3', label: '2:3', ratio: 2 / 3 },
  { value: '9:16', label: '9:16', ratio: 9 / 16 },
];

/** The formats of a new installation, and of one upgraded from 3.x */
export const DEFAULT_FORMATS: Format[] = [
  { name: 'Wide', aspectRatio: '16:9', width: 1920 },
  { name: 'Hero', aspectRatio: '21:9', width: 1920 },
  { name: 'Card', aspectRatio: '4:3', width: 800 },
  { name: 'Square', aspectRatio: '1:1', width: 800 },
  { name: 'Portrait', aspectRatio: '3:4', width: 900 },
  { name: 'Original', aspectRatio: 'original', width: 'original' },
];

export const FIELD_EXTENSION_ID = 'mediaLayouts';

export const MODE_OPTIONS = [
  { value: 'single', label: 'One image' },
  { value: 'multiple', label: 'Several images' },
] as const;
