import {
  connect,
  type MainNavigationTabsCtx,
  type RenderPageCtx,
} from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import { mount } from './utils/mount';
import { readPluginParameters } from './utils/parameters';
import { isRoleAllowed } from './utils/permissions';

const PAGE_ID = 'find-and-replace';

function canShowNavigation(
  ctx: Pick<MainNavigationTabsCtx | RenderPageCtx, 'plugin' | 'currentRole'>,
): boolean {
  const params = readPluginParameters(ctx.plugin.attributes.parameters);
  return isRoleAllowed(params, ctx.currentRole.id);
}

// Screens load on demand (see utils/mount.ts): keep static imports here to
// what the hidden hooks iframe needs.
connect({
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  mainNavigationTabs(ctx) {
    if (!canShowNavigation(ctx)) {
      return [];
    }

    return [
      {
        label: 'Find and replace',
        icon: 'file-search',
        placement: ['after', 'content'],
        pointsTo: { pageId: PAGE_ID },
      },
    ];
  },
  renderPage(pageId, ctx) {
    if (pageId !== PAGE_ID) {
      return;
    }

    mount(import('./entrypoints/FindReplacePage'), ctx);
  },
});
