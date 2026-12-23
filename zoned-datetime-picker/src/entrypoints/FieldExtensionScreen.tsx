import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import { ZonedDateTimePicker } from '../components/ZonedDateTimePicker';

export default function FieldExtensionScreen({
  ctx,
}: {
  ctx: RenderFieldExtensionCtx;
}) {
  return (
    <Canvas ctx={ctx}>
      <ZonedDateTimePicker ctx={ctx} />
    </Canvas>
  );
}
