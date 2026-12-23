/**
 * What the role of the user allows.
 *
 * @module utils/permissions
 */

import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';

/** Whether the user can read and change every record of the environment */
export function hasFullAccess(
  ctx: Pick<RenderConfigScreenCtx, 'currentRole' | 'environment'>,
): boolean {
  const {
    positive_item_type_permissions: allowed,
    negative_item_type_permissions: denied,
  } = ctx.currentRole.meta.final_permissions;

  return (
    !denied.some(({ environment }) => environment === ctx.environment) &&
    allowed.some(
      (rule) =>
        rule.environment === ctx.environment &&
        rule.action === 'all' &&
        rule.on_creator === 'anyone' &&
        !rule.item_type &&
        !rule.workflow &&
        (rule.localization_scope ?? 'all') === 'all',
    )
  );
}
