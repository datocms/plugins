import type { RenderItemFormSidebarPanelCtx } from 'datocms-plugin-sdk';
import { contextKey } from '../utils/contextKey';
import RecordPanel from './RecordPanel';

/** The panel as the hook renders it: another record or model starts afresh. */
export default function RecordPanelEntry({
  ctx,
}: {
  ctx: RenderItemFormSidebarPanelCtx;
}) {
  return (
    <RecordPanel
      key={`${contextKey(ctx)}:${ctx.item?.id ?? 'new'}:${ctx.itemType.id}`}
      ctx={ctx}
    />
  );
}
