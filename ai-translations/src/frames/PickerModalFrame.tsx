import type { RenderModalCtx } from 'datocms-plugin-sdk';
import AITranslationsPickerModal, {
  type AITranslationsPickerModalParams,
  PICKER_DISMISSED,
} from '../components/AITranslationsPickerModal';
import { renderFrame } from '../utils/render';

export default function showPickerModal(ctx: RenderModalCtx): void {
  renderFrame(
    ctx,
    <AITranslationsPickerModal
      ctx={ctx}
      parameters={ctx.parameters as unknown as AITranslationsPickerModalParams}
    />,
    { onClose: () => ctx.resolve(PICKER_DISMISSED) },
  );
}
