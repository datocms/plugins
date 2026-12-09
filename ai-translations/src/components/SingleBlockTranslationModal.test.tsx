import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import type { RenderModalCtx } from 'datocms-plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ctxParamsType } from '../entrypoints/Config/ConfigScreen';
import { makeCtx, renderWithCanvas } from '../test/renderWithCanvas';
import { translateFieldValueDirect } from '../utils/translation/TranslateField';
import SingleBlockTranslationModal from './SingleBlockTranslationModal';

vi.mock('../utils/translation/TranslateField', () => ({
  translateFieldValueDirect: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const source = [
  { itemTypeId: 'text', title: 'Eins', itemId: 'one' },
  { itemTypeId: 'text', title: 'Zwei', itemId: 'two' },
];
const settings = {
  vendor: 'deepl',
  translationFields: ['rich_text', 'single_line'],
  apiKeysToBeExcludedFromThisPlugin: ['booking_url'],
} as ctxParamsType;

function pickSecondBlock() {
  const ctx = makeCtx<RenderModalCtx>({
    itemTypes: {
      text: {
        attributes: { name: 'Text' },
        relationships: { presentation_title_field: { data: { id: 'title' } } },
      },
    },
    fields: { title: { attributes: { api_key: 'title' } } },
    currentUserAccessToken: 'test',
    environment: 'sandbox',
    cmaBaseUrl: 'https://cma.example',
    resolve: vi.fn(),
  });
  renderWithCanvas(
    <SingleBlockTranslationModal
      ctx={ctx}
      settings={settings}
      params={{
        source,
        fromLocale: 'de',
        toLocale: 'en',
        fieldId: 'content',
        recordContext: 'Page title',
      }}
    />,
    ctx,
  );
  fireEvent.keyDown(screen.getByRole('combobox', { name: /Block in German/ }), {
    key: 'ArrowDown',
  });
  fireEvent.click(screen.getByRole('option', { name: '2. Text — Zwei' }));
  fireEvent.click(screen.getByRole('button', { name: 'Translate and append' }));
  return ctx;
}

describe('single block translation picker', () => {
  it('translates only the selected block with the configured settings', async () => {
    const translated = { itemTypeId: 'text', title: 'Two' };
    vi.mocked(translateFieldValueDirect).mockResolvedValue([translated]);
    const ctx = pickSecondBlock();
    await waitFor(() =>
      expect(ctx.resolve).toHaveBeenCalledExactlyOnceWith(translated),
    );
    expect(translateFieldValueDirect).toHaveBeenCalledExactlyOnceWith(
      [source[1]],
      settings,
      'en',
      'de',
      'rich_text',
      'test',
      'content',
      'sandbox',
      { abortSignal: expect.any(AbortSignal) },
      'Page title',
      undefined,
      ctx.cmaBaseUrl,
    );
  });

  it('discards a translation that finishes after Cancel', async () => {
    let finish = () => {};
    const pending = new Promise<unknown>((resolve) => {
      finish = () => resolve([{ itemTypeId: 'text' }]);
    });
    vi.mocked(translateFieldValueDirect).mockReturnValue(pending);
    const ctx = pickSecondBlock();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {
      finish();
      await pending;
    });
    expect(ctx.resolve).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('keeps the form untouched if translation fails', async () => {
    vi.mocked(translateFieldValueDirect).mockRejectedValue(
      new Error('Provider failure'),
    );
    const ctx = pickSecondBlock();
    await screen.findByText(/Provider failure/i);
    expect(ctx.resolve).not.toHaveBeenCalled();
  });
});
