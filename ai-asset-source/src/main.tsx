import { connect } from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import { mount } from './utils/mount';

const ASSET_SOURCE_ID = 'dall-e';

const imageGeneratorAssetSource = {
  id: ASSET_SOURCE_ID,
  name: 'AI Asset Source',
  icon: 'image' as const,
  modal: {
    width: 1200,
  },
};

connect({
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreenRoot'), ctx);
  },
  assetSources() {
    return [imageGeneratorAssetSource];
  },
  renderAssetSource(assetSourceId, ctx) {
    if (assetSourceId !== ASSET_SOURCE_ID) {
      return;
    }

    mount(import('./entrypoints/AssetBrowserScreen'), ctx);
  },
});
