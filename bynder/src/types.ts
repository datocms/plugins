export const ASSET_TYPES = ['image', 'video', 'document', 'audio'] as const;

/** The types of asset the plugin picks. Bynder's 3D assets are left out. */
export type BynderAssetType = (typeof ASSET_TYPES)[number];

/**
 * One picked asset, as the field stores it: a copy of what Bynder said when
 * the editor picked it (or last updated it), complete enough for a website to
 * show the asset without calling Bynder.
 */
export type BynderAsset = {
  /** The ID of the asset in Bynder */
  id: string;
  name: string;
  type: BynderAssetType;
  description: string;
  copyright: string;
  tags: string[];
  /** The extension of the original file, lower case, without the dot */
  extension: string | null;
  /** The size of the original in pixels, when Bynder knows it */
  width: number | null;
  height: number | null;
  /** The size of the original file in bytes */
  fileSize: number | null;
  /**
   * The public derivatives of the asset, by name: Bynder's own (`mini`,
   * `thul`, `webimage`) and the portal's custom ones
   */
  derivatives: Record<string, string>;
  /** The original file, only when the asset is public in Bynder */
  originalUrl: string | null;
  /** The preview files of a video */
  videoPreviewUrls: string[];
  /**
   * The base of the asset's Dynamic Asset Transformations URLs, on portals
   * that have them
   */
  transformBaseUrl: string | null;
  /** The focus point of the original, as fractions of its width and height */
  focusPoint: { x: number; y: number } | null;
  /** The asset's metaproperties, by name */
  metaproperties: Record<string, string[]>;
  /** When Bynder last changed the asset */
  dateModified: string;
};

/** What a field stores, as a JSON string. An empty field stores null. */
export type BynderDocumentV1 = {
  version: 1;
  assets: BynderAsset[];
};

export type Cardinality = 'single' | 'multiple';

export type BynderFieldParametersV1 = {
  paramsVersion: '1';
  cardinality: Cardinality;
  /** The types of asset editors can pick */
  assetTypes: BynderAssetType[];
};

export type BynderConnection = {
  /** The origin of the portal, such as https://example.bynder.com */
  portalUrl: string;
  token: string;
};

/**
 * What happens when a record with assets that Bynder archived or deleted is
 * published from DatoCMS
 */
export type PublishCheck = 'confirm' | 'block' | 'off';

export type BynderPluginParametersV1 = BynderConnection & {
  paramsVersion: '1';
  publishCheck: PublishCheck;
};

export type PickerModalParameters = {
  fieldParameters: BynderFieldParametersV1;
  /** The assets already in the field, selected when the picker opens */
  assets: BynderAsset[];
  /** The height the picker opens at, in pixels */
  height: number;
};

export type PickerModalResult = {
  assets: BynderAsset[];
};
