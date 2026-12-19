import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import ConfigScreen from '@/entrypoints/ConfigScreen';
import { TEXTS } from '@/texts';

/** What the frame of the plugin settings draws (see utils/mount.ts) */
export default function ConfigScreenFrame({
  ctx,
}: {
  ctx: RenderConfigScreenCtx;
}) {
  return (
    <Canvas ctx={ctx} texts={TEXTS}>
      <ConfigScreen ctx={ctx} />
    </Canvas>
  );
}
