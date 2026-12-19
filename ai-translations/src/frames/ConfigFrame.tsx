import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import ConfigScreen from '../entrypoints/Config/ConfigScreen';
import { renderFrame } from '../utils/render';

export default function showConfigScreen(ctx: RenderConfigScreenCtx): void {
  renderFrame(ctx, <ConfigScreen ctx={ctx} />);
}
