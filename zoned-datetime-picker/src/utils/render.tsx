import { type ComponentType, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let root: Root | null = null;

function getRoot(): Root {
  if (!root) {
    const container = document.getElementById('root');
    if (!container) {
      throw new Error('Root element not found');
    }
    root = createRoot(container);
  }
  return root;
}

/**
 * Render a screen into the plugin root with React StrictMode enabled.
 * Keeps rendering concerns separated from plugin wiring code.
 *
 * @param Component - Screen component taking the SDK `ctx`
 * @param ctx - Render context passed to the screen
 * @returns void
 */
export function renderEntrypoint<Ctx>(
  Component: ComponentType<{ ctx: Ctx }>,
  ctx: Ctx,
): void {
  getRoot().render(
    <StrictMode>
      <Component ctx={ctx} />
    </StrictMode>,
  );
}
