import Canvas, { type CanvasProps } from 'datocms-react-ui/Canvas';
import { LucideProvider } from 'lucide-react';
import { type ComponentType, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TEXTS } from '../texts';

let root: Root | null = null;

// Lucide draws its icons at 24px; the kit's icons are 1em, the size of the
// text around them. The provider's type takes only a number, but the size goes
// straight to the width and height of the svg.
const ICON_SIZE = '1em' as unknown as number;

export type RenderOptions = {
  /** For a frame that gets its size from the host */
  noAutoResizer?: boolean;
  /** A change of key starts the screen again */
  key?: string;
};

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

/** Draws a screen of the plugin in the Canvas that every screen shares */
export function renderEntrypoint<Ctx extends CanvasProps['ctx']>(
  Component: ComponentType<{ ctx: Ctx }>,
  ctx: Ctx,
  { noAutoResizer, key }: RenderOptions = {},
): void {
  getRoot().render(
    <StrictMode>
      <LucideProvider size={ICON_SIZE}>
        <Canvas ctx={ctx} texts={TEXTS} noAutoResizer={noAutoResizer}>
          <Component key={key} ctx={ctx} />
        </Canvas>
      </LucideProvider>
    </StrictMode>,
  );
}
