import { describe, expect, it } from 'vitest';
import { hasFullAccess } from './permissions';

const everything = {
  environment: 'main',
  action: 'all',
  on_creator: 'anyone',
  item_type: null,
  workflow: null,
  localization_scope: 'all',
};

function canReplace(allowed: object[], denied: object[] = []): boolean {
  return hasFullAccess({
    environment: 'main',
    currentRole: {
      meta: {
        final_permissions: {
          positive_item_type_permissions: allowed,
          negative_item_type_permissions: denied,
        },
      },
    },
  } as unknown as Parameters<typeof hasFullAccess>[0]);
}

describe('hasFullAccess', () => {
  it('needs a rule for every action on every record', () => {
    expect(canReplace([everything])).toBe(true);
    expect(canReplace([{ ...everything, localization_scope: null }])).toBe(
      true,
    );
    expect(canReplace([])).toBe(false);
  });

  it.each([
    ['another environment', { environment: 'sandbox' }],
    ['a single action', { action: 'read' }],
    ['their own records', { on_creator: 'self' }],
    ['a single model', { item_type: 'page' }],
    ['a single workflow', { workflow: 'review' }],
    ['some locales', { localization_scope: 'localized' }],
  ])('refuses a role limited to %s', (_name, limit) => {
    expect(canReplace([{ ...everything, ...limit }])).toBe(false);
  });

  it('refuses a role with an exception in this environment only', () => {
    const exception = { ...everything, item_type: 'page' };
    expect(canReplace([everything], [exception])).toBe(false);
    expect(
      canReplace([everything], [{ ...exception, environment: 'sandbox' }]),
    ).toBe(true);
  });
});
