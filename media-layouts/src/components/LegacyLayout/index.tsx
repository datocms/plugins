import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Callout from 'datocms-react-ui/Callout';
import type { LegacyLayoutValue } from '../../types';
import AssetItem, { AssetGrid } from '../AssetCard';
import s from './styles.module.css';

type Props = {
  ctx: RenderFieldExtensionCtx;
  value: LegacyLayoutValue;
};

const noop = () => {};

/**
 * The value of a field that was in Layout mode, before 4.0: a note, then
 * the image of each slot, read-only, under the name of its slot.
 */
export default function LegacyLayout({ ctx, value }: Props) {
  const slotName = (slotId: string) =>
    value.layout.slots.find((slot) => slot.id === slotId)?.label?.trim() ||
    'Untitled slot';

  return (
    <div className={s.layout}>
      <Callout>
        This field uses a layout, which Media Layouts no longer supports. Its
        images stay in the record, read-only.
      </Callout>
      {value.assignments.length > 0 && (
        <AssetGrid>
          {value.assignments.map((assignment, index) => (
            <div key={assignment.slotId} className={s.slot}>
              <span className={s.name}>{slotName(assignment.slotId)}</span>
              <AssetItem
                ctx={ctx}
                item={assignment}
                index={index}
                formats={[]}
                disabled
                onPickFormat={noop}
                onRemove={noop}
                onEditMetadata={noop}
              />
            </div>
          ))}
        </AssetGrid>
      )}
    </div>
  );
}
