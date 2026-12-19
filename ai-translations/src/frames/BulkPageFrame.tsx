import type { RenderPageCtx } from 'datocms-plugin-sdk';
import AIBulkTranslationsPage from '../entrypoints/CustomPage/AIBulkTranslationsPage';
import { renderFrame } from '../utils/render';

export default function showBulkPage(ctx: RenderPageCtx): void {
  // A full-height page: the frame keeps the size the host gives it
  renderFrame(ctx, <AIBulkTranslationsPage ctx={ctx} />, {
    noAutoResizer: true,
    page: true,
  });
}
