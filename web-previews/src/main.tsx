// The kit stylesheet loads first, thus the CSS modules of the plugin come
// after it and win at the same specificity
import 'datocms-react-ui/styles.css';
import { connect } from 'datocms-plugin-sdk';
import {
  getVisualEditingFrontends,
  normalizeParameters,
  type Parameters,
} from './types';
import { mount } from './utils/mount';
import { readSidebarWidth } from './utils/persistedWidth';

// The screens load on demand (see utils/mount.ts), each in its own frame.
// Keep the imports of this file to what the hooks below need: the CMS runs
// them in a hidden frame at every load, and that frame draws nothing.

connect({
  mainNavigationTabs(ctx) {
    const params = normalizeParameters(
      ctx.plugin.attributes.parameters as Parameters,
    );

    if (!params.showVisualTab) {
      return [];
    }

    const visualEditingFrontends = getVisualEditingFrontends(params);

    return visualEditingFrontends.length > 0
      ? [
          {
            label: 'Visual Editing',
            icon: 'eye',
            pointsTo: {
              inspectorId: 'visual',
            },
            placement: ['before', 'content'],
          },
        ]
      : [];
  },
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  itemFormSidebarPanels(_itemType, ctx) {
    const { previewLinksSidebarPanel } = normalizeParameters(
      ctx.plugin.attributes.parameters as Parameters,
    );

    // Only register the sidebar panel if it's enabled
    if (!previewLinksSidebarPanel) {
      return [];
    }

    return [
      {
        id: 'webPreviews',
        label: 'Preview links',
        startOpen: previewLinksSidebarPanel.startOpen,
        placement: ['after', 'info'],
      },
    ];
  },
  renderItemFormSidebarPanel(_sidebarPanelId, ctx) {
    // The first save of a record starts the panel again: no frontend
    // answered for the unsaved record, so the links of the saved record load
    // with their spinner
    mount(import('./entrypoints/SidebarPanel'), ctx, {
      key: ctx.item ? 'saved' : 'new',
    });
  },
  itemFormOutlets(itemType, ctx) {
    if (itemType.attributes.modular_block) {
      return [];
    }

    const { frontends, previewLinksFormOutlet } = normalizeParameters(
      ctx.plugin.attributes.parameters as Parameters,
    );

    if (
      !previewLinksFormOutlet ||
      !frontends.some((f) => !f.disabled && f.previewLinks)
    ) {
      return [];
    }

    return [{ id: 'webPreviewsLinks', initialHeight: 0 }];
  },
  renderItemFormOutlet(_itemFormOutletId, ctx) {
    mount(import('./entrypoints/FormPreviewLinks'), ctx);
  },
  itemFormSidebars(_itemType, ctx) {
    const { previewLinksSidebar } = normalizeParameters(
      ctx.plugin.attributes.parameters as Parameters,
    );

    // Only register the sidebar if it's enabled
    if (!previewLinksSidebar) {
      return [];
    }

    return [
      {
        id: 'webPreviews',
        label: 'Website preview',
        preferredWidth:
          readSidebarWidth(ctx.site) || previewLinksSidebar.defaultWidth,
      },
    ];
  },
  // The preview sidebar, the Visual tab and the panels of the inspector get
  // the size of their frame from the host: no auto-resizer
  renderItemFormSidebar(_sidebarId, ctx) {
    // As the panel, it starts again on the first save of the record
    mount(import('./entrypoints/SidebarFrame'), ctx, {
      noAutoResizer: true,
      key: ctx.item ? 'saved' : 'new',
    });
  },
  renderInspector(_inspectorId, ctx) {
    mount(import('./entrypoints/Inspector'), ctx, { noAutoResizer: true });
  },
  renderInspectorPanel(panelId, ctx) {
    switch (panelId) {
      case 'CONTENT_COMING_FROM_WRONG_ENVIRONMENT':
        return mount(import('./entrypoints/WrongEnvironmentPanel'), ctx, {
          noAutoResizer: true,
        });
      case 'WEBSITE_NOT_CONNECTED':
        return mount(import('./entrypoints/NotConnectedPanel'), ctx, {
          noAutoResizer: true,
        });
      default:
        return mount(import('./entrypoints/InspectorLoading'), ctx, {
          noAutoResizer: true,
        });
    }
  },
});
