// The screens load on demand (see utils/mount.ts): TipTap, the DatoCMS UI kit
// and React stay out of the hidden frame that the CMS opens at every load to
// run the hooks below. Keep the static imports to what that frame needs.

// The kit stylesheet loads first, thus the CSS modules of the plugin come
// after it and win at the same specificity
import 'datocms-react-ui/styles.css';
import {
  parsePluginParams,
  setCommentsModelIdForEnvironment,
} from '@utils/pluginParams';
import {
  connect,
  type OnBootCtx,
  type RenderConfigScreenCtx,
  type RenderItemFormSidebarCtx,
} from 'datocms-plugin-sdk';
import { PLUGIN_IDS } from '@/constants';
import { ensureCommentsModelExists } from '@/utils/commentsStorage';
import { logError, setDebugLoggingEnabled } from '@/utils/errorLogger';
import { mount } from '@/utils/mount';

connect({
  async onBoot(ctx: OnBootCtx) {
    const pluginParams = parsePluginParams(ctx.plugin.attributes.parameters);
    setDebugLoggingEnabled(pluginParams.debugLoggingEnabled);

    try {
      const commentsModelId = await ensureCommentsModelExists(ctx);

      if (
        commentsModelId &&
        pluginParams.commentsModelIdsByEnvironment[ctx.environment] !==
          commentsModelId
      ) {
        try {
          await ctx.updatePluginParameters(
            setCommentsModelIdForEnvironment(
              pluginParams,
              ctx.environment,
              commentsModelId,
            ),
          );
        } catch (updateError) {
          logError(
            'Failed to persist comments model ID during plugin boot',
            updateError,
            { environment: ctx.environment },
          );
        }
      }
    } catch (error) {
      // Don't throw - plugin can still view existing comments
      logError(
        'Failed to ensure comments model exists during plugin boot',
        error,
        {
          hasAccessToken: !!ctx.currentUserAccessToken,
        },
      );
      await ctx.alert(
        "Record comments couldn't check where comments are stored. " +
          'If you just installed the plugin, make sure your role can change the schema, then reload.',
      );
    }
  },
  renderConfigScreen(ctx: RenderConfigScreenCtx) {
    setDebugLoggingEnabled(
      parsePluginParams(ctx.plugin.attributes.parameters).debugLoggingEnabled,
    );
    mount(import('@/frames/ConfigScreenFrame'), ctx);
  },
  itemFormSidebars() {
    return [
      {
        id: PLUGIN_IDS.SIDEBAR,
        label: 'Comments',
      },
    ];
  },
  renderItemFormSidebar(sidebarId, ctx: RenderItemFormSidebarCtx) {
    setDebugLoggingEnabled(
      parsePluginParams(ctx.plugin.attributes.parameters).debugLoggingEnabled,
    );

    if (sidebarId === PLUGIN_IDS.SIDEBAR) {
      mount(import('@/frames/CommentsSidebarFrame'), ctx);
    }
  },
});
