import type { RenderModalCtx } from 'datocms-plugin-sdk';
import InvalidModalParameters from '../components/InvalidModalParameters';
import TranslationConfirmModal, {
  isTranslationConfirmModalParams,
} from '../components/TranslationConfirmModal';
import { renderFrame } from '../utils/render';

export default function showConfirmModal(ctx: RenderModalCtx): void {
  const close = () => ctx.resolve(false);
  if (!isTranslationConfirmModalParams(ctx.parameters)) {
    renderFrame(ctx, <InvalidModalParameters onClose={close} />);
    return;
  }
  renderFrame(
    ctx,
    <TranslationConfirmModal ctx={ctx} parameters={ctx.parameters} />,
    { onClose: close },
  );
}
