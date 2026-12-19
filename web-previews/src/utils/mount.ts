import type { CanvasProps } from 'datocms-react-ui/Canvas';
import type { ComponentType } from 'react';
import type { RenderOptions } from './render';

type Entrypoint<Ctx> = { default: ComponentType<{ ctx: Ctx }> };

export const LOAD_ERROR_MESSAGE =
  "Couldn't load the Web Previews plugin. Reload the page to try again.";

let latestCall = 0;
let rendered = false;

/**
 * Plain DOM, because the failure may be React or the UI kit itself. The kit's
 * `styles.css` is imported statically in `main.tsx`, so its `:root` font
 * variables exist; with no Canvas there are no color tokens, but the SDK sets
 * `color-scheme` on <html>, so the system colors follow dark mode.
 */
function showLoadError(): void {
  const container = document.getElementById('root');
  if (!container) return;
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = LOAD_ERROR_MESSAGE;
  message.style.cssText =
    'margin: 0; font-family: var(--base-font-family); font-size: var(--font-size-m); line-height: 1.4; color: CanvasText;';
  container.replaceChildren(message);
}

/**
 * Renders an entrypoint once its chunk and the React DOM chunk have loaded.
 * Each DatoCMS iframe runs a single hook, so loading screens on demand keeps
 * the UI out of the hidden hooks iframe and the other screens out of each
 * one. The SDK calls a render hook again on every ctx change and the chunks
 * can settle out of order, so only the latest call renders. If a chunk fails
 * to load (a network blip, or a stale deploy), the frame says so instead of
 * staying blank.
 */
export function mount<Ctx extends CanvasProps['ctx']>(
  entrypoint: Promise<Entrypoint<Ctx>>,
  ctx: Ctx,
  options?: RenderOptions,
): void {
  latestCall += 1;
  const call = latestCall;
  Promise.all([import('./render'), entrypoint])
    .then(([{ renderEntrypoint }, { default: Component }]) => {
      if (call !== latestCall) return;
      renderEntrypoint(Component, ctx, options);
      rendered = true;
    })
    .catch((error: unknown) => {
      if (call !== latestCall) return;
      console.error('Web Previews plugin: a screen failed to load.', error);
      // Once React owns the root, keep the last good screen on display.
      if (!rendered) showLoadError();
    });
}
