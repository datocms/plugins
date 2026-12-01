export type AspectRatioOption = {
  value: string;
  label: string;
  ratio: number | null; // null for 'original'
};

export type WidthValue = number | 'original';

/**
 * A format: a named crop and output width, set once in the plugin
 * settings. Editors pick one for each image.
 */
export type Format = {
  name: string;
  /** 'original' (no crop), a preset like '16:9', or a custom 'W:H' */
  aspectRatio: string;
  width: WidthValue;
};

// The data stored for each asset in the JSON field
export type MediaLayoutItem = {
  /** Stable per-item unique identifier for React key prop (not persisted in JSON). */
  _itemId?: string;
  uploadId: string;
  url: string;
  filename: string;
  format: string | null;
  size: number;
  alt: string | null;
  title: string | null;
  /** Set by the plugin before 4.0, when the field had the CSS class option */
  cssClass?: string;
  /** Set by the plugin before 4.0, when the field had the lazy loading option */
  lazyLoading?: boolean;
  focalPoint: { x: number; y: number } | null;
  /** The name of the format of the image, or null when it has none */
  formatName?: string | null;
  aspectRatio: string;
  /** Before 4.0, a custom ratio was stored here, with aspectRatio 'custom' */
  customAspectRatio?: string;
  width: WidthValue;
  height: number; // Calculated from width and aspectRatio for easy imgix param usage
  originalWidth: number | null; // Original image dimensions for "original" aspect ratio
  originalHeight: number | null;
};

// Field value types
export type SingleFieldValue = MediaLayoutItem | null;
export type MultipleFieldValue = MediaLayoutItem[];

/**
 * The value of a field in Layout mode, which the plugin had before 4.0. The
 * editor still shows its images, read-only.
 */
export type LegacyLayoutValue = {
  layout: {
    slots: { id: string; label?: string }[];
  };
  assignments: (MediaLayoutItem & { slotId: string })[];
};

// Plugin parameters
export type GlobalParams = {
  paramsVersion: '2';
  formats: Format[];
};

export type FieldMode = 'single' | 'multiple';

// Field parameters, as they are stored
export type FieldParams = {
  paramsVersion: '3';
  mode: FieldMode;
  /** The names of the formats that editors can pick; empty for all */
  formats: string[];
};

// Field parameters, normalized from any version
export type ValidFieldParams = {
  /** null for a field that was in Layout mode, before 4.0 */
  mode: FieldMode | null;
  formats: string[];
};

// A raw upload payload, as `client.uploads.rawFind` returns it. Raw methods
// don't normalize `default_field_metadata`, so its shape depends on whether the
// environment has the non-localized focal points opt-in — hence it's left out:
// nothing here reads it, and uploads that carry metadata reach the plugin
// through `ctx`, already field-keyed, typed as the SDK's own `Upload`.
export type UploadAttributes = {
  filename: string;
  url: string;
  width: number | null;
  height: number | null;
  format: string | null;
  size: number;
};

export type Upload = {
  id: string;
  type: 'upload';
  attributes: UploadAttributes;
};
