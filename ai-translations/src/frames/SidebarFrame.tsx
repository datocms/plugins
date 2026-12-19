import type { RenderItemFormSidebarPanelCtx } from 'datocms-plugin-sdk';
import TranslateSidebar from '../entrypoints/Sidebar/TranslateSidebar';
import { renderFrame } from '../utils/render';

export default function showSidebar(ctx: RenderItemFormSidebarPanelCtx): void {
  renderFrame(ctx, <TranslateSidebar ctx={ctx} />);
}
