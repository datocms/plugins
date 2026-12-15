import type { ApiTypes, Client } from '@datocms/cma-client-browser';

export type CMAClient = Client;

export type Field = Omit<ApiTypes.Field, 'validators'> & {
  validators: Record<string, unknown>;
};

export type ItemType = ApiTypes.ItemType;

export type BlockFieldType = 'rich_text' | 'single_block' | 'structured_text';

/** A field where the block sits, right there or deep inside another block */
export type BlockField = {
  id: string;
  apiKey: string;
  label: string;
  type: BlockFieldType;
  localized: boolean;
  /** The model or the block that the field belongs to */
  itemTypeId: string;
  /** False when the block only sits inside the other blocks of the field */
  direct: boolean;
};

/** Every way that leads from a record to the block */
export type BlockUsage = {
  block: ItemType;
  itemTypes: Map<string, ItemType>;
  /** The fields that lead to the block, by the model or block they belong to */
  fields: Map<string, BlockField[]>;
};

/**
 * Why a record can't be converted:
 * - `invalid`: it has validation errors, so the API refuses to save it
 * - `unpublished_changes`: its live version and its draft differ. Deleting the
 *   block would take it away from the live version too
 */
export type RecordIssue = {
  recordId: string;
  modelId: string;
  title: string;
  reason: string;
  /** The issue matters only when the original block is deleted */
  onlyOnReplace: boolean;
};

export type BlockAnalysis = {
  usage: BlockUsage;
  /** The records that contain the block */
  recordsCount: number;
  issues: RecordIssue[];
  /** The blocks that sit in records the user can't access */
  hiddenBlocksCount: number;
};

/** The links field that goes next to a Modular content or Single block field */
export type LinksField = {
  id: string;
  apiKey: string;
  label: string;
  single: boolean;
  source: {
    id: string;
    itemTypeId: string;
    apiKey: string;
    label: string;
    hint: string | null;
    position: number;
    /** `size` or `required`, which a links field supports too */
    validators: Record<string, unknown>;
  };
};

/**
 * A conversion, from its first change to its last. It's saved in the plugin
 * parameters while it runs, so a conversion that stops halfway can be
 * continued or undone.
 *
 * - `copying` only adds: the new model, its records and the links to them
 * - `replacing` deletes the original block. It starts only after every block
 *   was checked against its copy
 * - `undoing` removes what `copying` added
 */
export type Conversion = {
  stage: 'copying' | 'replacing' | 'undoing';
  block: { id: string; name: string; apiKey: string };
  model: {
    id: string;
    name: string;
    apiKey: string;
    localized: boolean;
    draftMode: boolean;
    draftSaving: boolean;
  };
  replace: boolean;
  publish: boolean;
  linksFields: LinksField[];
  /** The Structured text fields, with the record links they allowed before */
  textFields: Array<{ id: string; recordLinks: Record<string, unknown> }>;
};

export type ConversionProgress = {
  step: string;
  details?: string;
  /** From 0 to 100 */
  percentage: number;
};

export type ProgressCallback = (progress: ConversionProgress) => void;

/** The share of a step that's done, from 0 to 1, and the model it works on */
export type ShareCallback = (share: number, modelName?: string) => void;

export type ConversionResult = {
  modelApiKey: string;
  /** The records of the new model */
  recordsCount: number;
  fieldsCount: number;
  /** The records left as they were, with the reason */
  skipped: RecordIssue[];
  /** What the user should know about the result */
  warnings: string[];
};
