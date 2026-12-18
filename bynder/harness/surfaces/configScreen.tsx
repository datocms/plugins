import ConfigScreen from '../../src/entrypoints/ConfigScreen';
import { type BynderMode, installMockBynder, setBynderMode } from '../mockBynder';
import { MOCK_PORTAL } from '../mockCtx';
import { defineSurface } from '../surface';

/** The plugin settings (renderConfigScreen), saved against the mock portal */

const CONNECTED = {
  paramsVersion: '1',
  portalUrl: MOCK_PORTAL,
  token: 'harness-token',
  publishCheck: 'confirm',
};

const MODES: Record<string, BynderMode> = {
  'token-rejected': 'unauthorized',
  offline: 'offline',
};

export default defineSurface({
  id: 'config',
  title: 'Plugin settings',
  kind: 'config',
  states: {
    new: {
      pluginParameters: {},
      description: 'A new installation: nothing saved yet.',
    },
    connected: {
      pluginParameters: CONNECTED,
      description: 'A saved connection. Save stays disabled until a change.',
    },
    'token-rejected': {
      pluginParameters: { ...CONNECTED, token: '' },
      description: 'Type a token and save: Bynder answers 401.',
    },
    offline: {
      pluginParameters: { ...CONNECTED, token: '' },
      description: 'Type a token and save: the portal is unreachable.',
    },
    'read-only': {
      pluginParameters: CONNECTED,
      canEditSchema: false,
      description: 'A role that cannot edit the schema.',
    },
  },
  render: (ctx, state) => {
    installMockBynder();
    setBynderMode(MODES[state.name] ?? 'ok');
    return <ConfigScreen ctx={ctx()} />;
  },
});
