import type { RenderModalCtx } from 'datocms-plugin-sdk';
import type { ComponentProps } from 'react';
import InvalidModalParameters from '../components/InvalidModalParameters';
import TranslationProgressModal from '../components/TranslationProgressModal';
import { renderFrame } from '../utils/render';

type TranslationProgressModalParams = ComponentProps<
  typeof TranslationProgressModal
>['parameters'];

/**
 * Type guard for TranslationProgressModalParams.
 * Validates that modal parameters contain all required fields.
 *
 * @param params - The parameters to validate.
 * @returns True if params has all required TranslationProgressModalParams fields.
 */
function isTranslationProgressModalParams(
  params: unknown,
): params is TranslationProgressModalParams {
  if (!params || typeof params !== 'object') return false;
  const p = params as Record<string, unknown>;
  return (
    typeof p.totalRecords === 'number' &&
    typeof p.fromLocale === 'string' &&
    Array.isArray(p.toLocales) &&
    typeof p.accessToken === 'string' &&
    typeof p.pluginParams === 'object' &&
    p.pluginParams !== null &&
    Array.isArray(p.itemIds)
  );
}

export default function showProgressModal(ctx: RenderModalCtx): void {
  const close = () => ctx.resolve(null);
  if (!isTranslationProgressModalParams(ctx.parameters)) {
    renderFrame(ctx, <InvalidModalParameters onClose={close} />);
    return;
  }
  // The modal sizes its frame itself (useFrameHeight): its list of
  // records scrolls, and the auto-resizer would grow the frame to fit
  // the rows clipped by that box.
  renderFrame(
    ctx,
    <TranslationProgressModal ctx={ctx} parameters={ctx.parameters} />,
    { noAutoResizer: true, onClose: close },
  );
}
