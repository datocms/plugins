import type { RenderModalCtx } from 'datocms-plugin-sdk';
import BlankSlate from 'datocms-react-ui/BlankSlate';
import Button from 'datocms-react-ui/Button';
import Canvas from 'datocms-react-ui/Canvas';
import { PICKER_MODAL_HEIGHT, PICKER_MODAL_ID } from '../../src/constants';
import PickerModal from '../../src/entrypoints/PickerModal';
import { assetFromMedia, parseDocument } from '../../src/lib/assets';
import { isRecord, normalizeFieldParameters } from '../../src/lib/parameters';
import type { PickerModalResult } from '../../src/types';
import {
  type BynderMode,
  installMockBynder,
  LIBRARY,
  setBynderMode,
} from '../mockBynder';
import { defineSurface, type SurfaceState } from '../surface';

/**
 * The picker (renderModal 'bynderPicker'). Its library is Bynder's Compact
 * View, which only runs against a real portal, so the harness shows the
 * picker's own messages and, in place of the library, a stand-in that
 * answers the way the picker does.
 */

const ANY = ['image', 'video', 'document', 'audio'];
const parameters = (
  cardinality: 'single' | 'multiple',
  assetTypes: string[],
  picked: number[] = [],
) => ({
  fieldParameters: { paramsVersion: '1', cardinality, assetTypes },
  assets: picked.map((index) => assetFromMedia(LIBRARY[index])),
  height: PICKER_MODAL_HEIGHT,
});

const MODES: Record<string, BynderMode> = {
  'token-rejected': 'unauthorized',
  offline: 'offline',
};

/** The states that end before Compact View would load */
const REAL_STATES = [
  'token-rejected',
  'offline',
  'not-connected',
  'bad-parameters',
];

const states: Record<string, SurfaceState> = {
  'stand-in': {
    modalTitle: 'Select assets from Bynder',
    modalParameters: parameters('multiple', ANY, [0, 3]),
    description: 'In place of Compact View, which needs a real portal.',
  },
  'token-rejected': {
    modalTitle: 'Select assets from Bynder',
    modalParameters: parameters('multiple', ANY),
  },
  offline: {
    modalTitle: 'Select assets from Bynder',
    modalParameters: parameters('multiple', ANY),
    canEditSchema: false,
  },
  'not-connected': {
    modalTitle: 'Select assets from Bynder',
    modalParameters: parameters('multiple', ANY),
    pluginParameters: {},
  },
  'bad-parameters': {
    modalTitle: 'Select assets from Bynder',
    modalParameters: {},
  },
};

/** Answers a selection from the mock library, as the picker would */
function StandIn({ ctx }: { ctx: RenderModalCtx }) {
  const modalParameters = isRecord(ctx.parameters) ? ctx.parameters : {};
  const { cardinality, assetTypes } = normalizeFieldParameters(
    modalParameters.fieldParameters,
  );
  const parsed = parseDocument({
    version: 1,
    assets: Array.isArray(modalParameters.assets) ? modalParameters.assets : [],
  });
  const stored = parsed.ok ? parsed.assets : [];
  const storedIds = new Set(stored.map((asset) => asset.id));
  const others = LIBRARY.map(assetFromMedia).filter(
    (asset) => assetTypes.includes(asset.type) && !storedIds.has(asset.id),
  );
  const multiple = cardinality === 'multiple';

  const answer = (result: PickerModalResult) => void ctx.resolve(result);

  return (
    <Canvas ctx={ctx}>
      <BlankSlate
        placement="inline"
        title="Compact View needs a real portal"
        description="Choose what the picker answers."
        actions={
          <>
            <Button
              label={multiple ? 'Add two assets' : 'Pick another asset'}
              tone="primary"
              onClick={() =>
                answer({
                  assets: multiple
                    ? [...stored, ...others.slice(0, 2)]
                    : others.slice(0, 1),
                })
              }
            />
            <Button
              label="Clear the selection"
              onClick={() => answer({ assets: [] })}
            />
          </>
        }
      />
    </Canvas>
  );
}

export default defineSurface({
  id: PICKER_MODAL_ID,
  title: 'Asset picker',
  kind: 'modal',
  states,
  render: (ctx, state) => {
    installMockBynder();
    setBynderMode(MODES[state.name] ?? 'ok');
    return REAL_STATES.includes(state.name) ? (
      <PickerModal ctx={ctx()} />
    ) : (
      <StandIn ctx={ctx()} />
    );
  },
});
