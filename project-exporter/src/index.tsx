import {
  connect,
  type RenderItemFormSidebarPanelCtx,
} from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import './frame.css';
import { mount } from './utils/mount';

// The screens load on demand (see utils/mount.ts), so the hidden frame that
// the CMS opens at every load to run the hooks below carries none of the
// export code.

connect({
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  itemFormSidebarPanels() {
    return [
      {
        id: 'recordDownloader',
        label: 'Record downloader',
        startOpen: true,
      },
    ];
  },
  renderItemFormSidebarPanel(
    _sidebarPanelId,
    ctx: RenderItemFormSidebarPanelCtx,
  ) {
    mount(import('./entrypoints/RecordDownloaderSidebar'), ctx);
  },
});
