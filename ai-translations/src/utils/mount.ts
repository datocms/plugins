/**
 * mount.ts
 * --------
 * Loads a screen on demand and shows it in the frame. Each DatoCMS iframe runs
 * a single hook, and the hidden frame that only registers the hooks runs none
 * of the render ones, so the screens, React DOM and the UI kit load only in
 * the frames that show them. The SDK calls a render hook again on every ctx
 * change and the chunks can settle out of order, so only the latest call
 * shows its screen.
 */

export const LOAD_ERROR_MESSAGE =
  "Couldn't load the AI Translations plugin. Reload the page to try again.";

let latestCall = 0;
let shown = false;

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
 * Shows a screen once its chunk has loaded. If a chunk fails to load (a
 * network blip, or a stale deploy), the frame says so instead of staying
 * blank.
 *
 * @param entrypoint - The dynamic import of the module that shows the screen.
 * @param show - Shows the screen with what the module exports.
 */
export function mount<Module>(
  entrypoint: Promise<Module>,
  show: (module: Module) => void,
): void {
  latestCall += 1;
  const call = latestCall;
  entrypoint
    .then((module) => {
      if (call !== latestCall) return;
      show(module);
      shown = true;
    })
    .catch((error: unknown) => {
      if (call !== latestCall) return;
      console.error('AI Translations: a screen failed to load.', error);
      // Once React owns the root, keep the last good screen on display.
      if (!shown) showLoadError();
    });
}
