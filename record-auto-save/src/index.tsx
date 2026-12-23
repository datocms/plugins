import {
  connect,
  type ItemFormOutletsCtx,
  type ItemType,
  type OnBootCtx,
  type RenderConfigScreenCtx,
  type RenderItemFormOutletCtx,
} from 'datocms-plugin-sdk';
import type { PluginParametersType } from './entrypoints/ConfigScreen';
import { mount } from './utils/mount';

/**
 * This file runs in the hidden frame that the CMS loads on every page. It
 * holds the hooks only: the timer of the outlet and the settings screen are
 * loaded by the frames that show them.
 */

function isActivatedOnModel(
  ctx: ItemFormOutletsCtx | RenderItemFormOutletCtx,
  itemType: ItemType,
): boolean {
  const pluginParameters = ctx.plugin.attributes
    .parameters as PluginParametersType;

  return (
    pluginParameters.selectedModels?.some(
      (item) => item.value === itemType.attributes.api_key,
    ) ?? false
  );
}

connect({
  async onBoot(ctx: OnBootCtx) {
    if (ctx.plugin.attributes.parameters?.parametersHaveBeenSet) {
      return;
    }
    await ctx.updatePluginParameters({
      selectedModels: [],
      autoSaveInterval: 5,
      showNotification: false,
      startTimerAfterEditingStops: false,
      parametersHaveBeenSet: true,
    });
  },
  itemFormOutlets(itemType: ItemType, ctx: ItemFormOutletsCtx) {
    // Every outlet is one more plugin frame in the record form. On the
    // models where auto-save is off there is nothing to run, so they get
    // none. The CMS asks again when the settings of the plugin change.
    if (!isActivatedOnModel(ctx, itemType)) {
      return [];
    }

    return [
      {
        id: 'auto_save',
        initialHeight: 0,
      },
    ];
  },
  renderItemFormOutlet(outletId: string, ctx: RenderItemFormOutletCtx) {
    if (outletId === 'auto_save') {
      if (isActivatedOnModel(ctx, ctx.itemType)) {
        // The outlet draws nothing, so its frame keeps its initial height of
        // 0, and it needs no Canvas or stylesheet around its timer
        mount(import('./entrypoints/AutoSave'), ctx);
      }
    }
  },
  renderConfigScreen(ctx: RenderConfigScreenCtx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
});
