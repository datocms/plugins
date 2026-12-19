import type { RenderModalCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import { DebugModal } from '../components/DebugModal';

export default function DebugModalScreen({ ctx }: { ctx: RenderModalCtx }) {
  return (
    <Canvas ctx={ctx}>
      <DebugModal ctx={ctx} />
    </Canvas>
  );
}
