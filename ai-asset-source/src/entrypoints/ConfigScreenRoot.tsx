import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import { LucideProvider } from 'lucide-react';
import { TEXTS } from '../texts';
import ConfigScreen from './ConfigScreen';

// Lucide draws its icons at 24px; the kit's icons are 1em, the size of the
// text around them. The provider's type takes only a number, but the size goes
// straight to the width and height of the svg.
const ICON_SIZE = '1em' as unknown as number;

export default function ConfigScreenRoot({
  ctx,
}: {
  ctx: RenderConfigScreenCtx;
}) {
  return (
    <Canvas ctx={ctx} texts={TEXTS}>
      <LucideProvider size={ICON_SIZE}>
        <ConfigScreen ctx={ctx} />
      </LucideProvider>
    </Canvas>
  );
}
