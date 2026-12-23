import 'datocms-react-ui/styles.css';
import { connect } from 'datocms-plugin-sdk';
import { PAGE_ID, PANEL_ID, SCOPE_MODAL_ID } from './constants';
import { mount } from './utils/mount';

// Screens load on demand (see utils/mount.ts): keep static imports here to
// what the hidden hooks iframe needs.
connect({
  contentAreaSidebarItems(ctx) {
    // Without the API permission the page can't scan: it stays out of the navigation.
    if (!ctx.plugin.attributes.permissions.includes('currentUserAccessToken'))
      return [];
    return [
      {
        label: 'Link checker',
        icon: 'link',
        pointsTo: { pageId: PAGE_ID },
        placement: ['after', 'menuItems'],
      },
    ];
  },
  renderPage(pageId, ctx) {
    switch (pageId) {
      case PAGE_ID:
        mount(import('./entrypoints/ProjectPageEntry'), ctx);
        break;
    }
  },
  itemFormSidebarPanels(itemType) {
    if (itemType.attributes.modular_block) return [];
    return [
      {
        id: PANEL_ID,
        label: 'Broken links',
        startOpen: false,
        placement: ['after', 'links'],
        // The idle panel: just the "Check links" action, 26px tall at the
        // sidebar's width. The host adds the frame's padding around it.
        initialHeight: 26,
      },
    ];
  },
  renderItemFormSidebarPanel(panelId, ctx) {
    switch (panelId) {
      case PANEL_ID:
        mount(import('./entrypoints/RecordPanelEntry'), ctx);
        break;
    }
  },
  renderModal(modalId, ctx) {
    switch (modalId) {
      case SCOPE_MODAL_ID:
        mount(import('./entrypoints/ScopeModal'), ctx);
        break;
    }
  },
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
});
