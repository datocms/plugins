import type { ExecuteFieldDropdownActionCtx } from 'datocms-plugin-sdk';
import { describe, expect, it, vi } from 'vitest';
import { appendTranslatedBlock, singleBlockSource } from './singleBlockAction';

const source = [
  { itemTypeId: 'text', itemId: 'de-one', title: 'Erster' },
  { itemTypeId: 'text', title: 'Noch nicht gespeichert' },
];
const translation = { itemTypeId: 'text', title: 'Unsaved' };

function fieldContext(target: unknown) {
  return {
    notice: vi.fn(),
    alert: vi.fn(),
    locale: 'de',
    field: {
      id: 'content-id',
      attributes: {
        localized: true,
        api_key: 'content',
        appearance: { editor: 'rich_text' },
      },
    },
    formValues: {
      internalLocales: ['de', 'en'],
      content: { de: source, en: target },
    },
    openModal: vi.fn().mockResolvedValue(translation),
    setFieldValue: vi.fn(),
    saveCurrentItem: vi.fn(),
  } as unknown as ExecuteFieldDropdownActionCtx;
}

describe('single block field action', () => {
  it('writes only the new slot in a target with its own layout and pending edits', async () => {
    const target = [
      { itemTypeId: 'links', itemId: 'en-links', url: '/book' },
      { itemTypeId: 'quote', quote: 'Unsaved edit' },
      { itemTypeId: 'text', itemId: 'en-one', title: 'Edited name' },
    ];
    const ctx = fieldContext(target);
    await appendTranslatedBlock(ctx, 'en');
    expect(ctx.openModal).toHaveBeenCalledWith(
      expect.objectContaining({
        parameters: expect.objectContaining({
          source,
          fromLocale: 'de',
          toLocale: 'en',
        }),
      }),
    );
    expect(ctx.setFieldValue).toHaveBeenCalledExactlyOnceWith(
      'content.en.3',
      translation,
    );
    expect(ctx.saveCurrentItem).not.toHaveBeenCalled();
  });

  it.each([undefined, null, []])(
    'appends at position zero in an empty locale',
    async (target) => {
      const ctx = fieldContext(target);
      await appendTranslatedBlock(ctx, 'en');
      expect(ctx.setFieldValue).toHaveBeenCalledExactlyOnceWith(
        'content.en.0',
        translation,
      );
    },
  );

  it('leaves the field alone when the picker is dismissed', async () => {
    const ctx = fieldContext([]);
    vi.mocked(ctx.openModal).mockResolvedValue(null);
    await appendTranslatedBlock(ctx, 'en');
    expect(ctx.setFieldValue).not.toHaveBeenCalled();
  });

  it('only offers blocks from a top-level localized Modular Content field', () => {
    const ctx = fieldContext([]);
    expect(singleBlockSource(ctx)).toEqual(source);
    expect(singleBlockSource({ ...ctx, parentField: ctx.field })).toEqual([]);
    expect(singleBlockSource({ ...ctx, disabled: true })).toEqual([]);
    expect(
      singleBlockSource({ ...ctx, formValues: { content: { en: source } } }),
    ).toEqual([]);
  });
});
