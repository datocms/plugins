import FieldExtension from '../../src/entrypoints/FieldExtension';
import { assetFromMedia, serializeDocument } from '../../src/lib/assets';
import {
  type BynderMode,
  installMockBynder,
  LIBRARY,
  setAssetOverride,
  setBynderMode,
} from '../mockBynder';
import { defineSurface, type SurfaceState } from '../surface';

/**
 * The field editor (renderFieldExtension 'bynderAssets') against the mock
 * portal. "Add" and "Replace" open the picker surface in a second frame.
 */

const SINGLE = { paramsVersion: '1', cardinality: 'single', assetTypes: ['image'] };
const MULTIPLE = {
  paramsVersion: '1',
  cardinality: 'multiple',
  assetTypes: ['image', 'video', 'document', 'audio'],
};

const stored = (...indexes: number[]) =>
  serializeDocument(indexes.map((index) => assetFromMedia(LIBRARY[index])));

/** What happened in Bynder after the assets of a state were picked */
const AFTER: Record<string, () => void> = {
  statuses: () => {
    setAssetOverride(LIBRARY[0].id, 'deleted');
    setAssetOverride(LIBRARY[1].id, { archive: 1 });
    setAssetOverride(LIBRARY[2].id, {
      name: 'Product on marble (retouched)',
      dateModified: '2026-11-30T10:00:00Z',
    });
    setAssetOverride(LIBRARY[4].id, { limited: 1, watermarked: 1 });
    setAssetOverride(LIBRARY[6].id, {
      description: 'A new description',
      dateModified: '2026-11-30T10:00:00Z',
    });
  },
  'single-changed': () => {
    setAssetOverride(LIBRARY[1].id, {
      name: 'Team offsite 2026',
      dateModified: '2026-11-30T10:00:00Z',
    });
  },
};

const MODES: Record<string, BynderMode> = {
  'check-fails-token': 'unauthorized',
  'check-fails-offline': 'offline',
};

const states: Record<string, SurfaceState> = {
  'single-empty': { fieldParameters: SINGLE, fieldLabel: 'Cover image' },
  'single-filled': {
    fieldParameters: SINGLE,
    fieldLabel: 'Cover image',
    value: stored(1),
  },
  'single-changed': {
    fieldParameters: SINGLE,
    fieldLabel: 'Cover image',
    value: stored(1),
    description: 'Bynder renamed the asset after it was picked.',
  },
  'multiple-empty': { fieldParameters: MULTIPLE, fieldLabel: 'Gallery' },
  'multiple-filled': {
    fieldParameters: MULTIPLE,
    fieldLabel: 'Gallery',
    value: stored(0, 2, 3, 5, 8),
    description: 'An image, a long name, a video, a document, a sound.',
  },
  statuses: {
    fieldParameters: MULTIPLE,
    fieldLabel: 'Gallery',
    value: stored(0, 1, 2, 4, 6, 7),
    description:
      'Deleted, archived, changed, limited and watermarked, changed, untouched.',
  },
  'in-block': {
    fieldParameters: MULTIPLE,
    fieldLabel: 'Gallery',
    value: stored(0, 3),
    background: 'raised',
  },
  disabled: {
    fieldParameters: MULTIPLE,
    fieldLabel: 'Gallery',
    value: stored(0, 3),
    disabled: true,
  },
  'disabled-empty': {
    fieldParameters: SINGLE,
    fieldLabel: 'Cover image',
    disabled: true,
  },
  'not-connected': {
    fieldParameters: SINGLE,
    pluginParameters: {},
    value: stored(1),
  },
  'not-connected-editor': {
    fieldParameters: SINGLE,
    pluginParameters: {},
    canEditSchema: false,
  },
  'check-fails-token': { fieldParameters: MULTIPLE, value: stored(0, 3) },
  'check-fails-offline': { fieldParameters: MULTIPLE, value: stored(0, 3) },
  'invalid-value': { fieldParameters: SINGLE, value: '{"hello": "world"}' },
  'newer-version': {
    fieldParameters: SINGLE,
    value: '{"version": 2, "assets": []}',
  },
  'unsupported-settings': { fieldParameters: {}, value: stored(1) },
  'not-json': { fieldParameters: SINGLE, fieldType: 'string' },
};

export default defineSurface({
  id: 'field',
  title: 'Field editor',
  kind: 'field',
  states,
  render: (ctx, state) => {
    installMockBynder();
    setBynderMode(MODES[state.name] ?? 'ok');
    AFTER[state.name]?.();
    return <FieldExtension ctx={ctx()} />;
  },
});
