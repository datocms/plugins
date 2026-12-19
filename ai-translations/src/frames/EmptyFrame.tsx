import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import { renderFrame } from '../utils/render';

export default function showEmptyFrame(ctx: RenderFieldExtensionCtx): void {
  renderFrame(ctx, null, { noAutoResizer: true });
}
