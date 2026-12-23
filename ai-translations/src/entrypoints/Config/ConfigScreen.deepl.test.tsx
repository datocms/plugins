/** The locale regional mappings through the settings screen: Save and what it saves. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx, renderWithCanvas } from '@/test/renderWithCanvas';
import { DEEPL_TARGETS } from '@/utils/translation/DeepLMap';
import ConfigScreen from './ConfigScreen';

vi.mock('@datocms/cma-client-browser', () => ({
  buildClient: () => ({ roles: { list: async () => [] } }),
}));

/** DeepL's `/v3/languages` answer; the glossaries are empty. */
function stubDeepL(targets: readonly string[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes(encodeURIComponent('/v3/languages'))
              ? targets.map((lang) => ({ lang, usable_as_target: true }))
              : { glossaries: [], style_rules: [] },
          ),
        ),
    ),
  );
}

async function renderScreen(
  locales: string[],
  deeplLocales?: Record<string, string>,
  deeplStyles?: Record<string, string>,
  vendor = 'deepl',
) {
  const updatePluginParameters = vi.fn().mockResolvedValue(undefined);
  const ctx = makeCtx<RenderConfigScreenCtx>({
    plugin: {
      attributes: {
        parameters: {
          vendor,
          apiKey: 'sk-key',
          gptModel: 'gpt-5',
          deeplApiKey: 'key',
          deeplLocales,
          deeplStyles,
        },
      },
    },
    site: { attributes: { locales, internal_domain: null } },
    itemTypes: {},
    currentRole: { meta: { final_permissions: {} } },
    updatePluginParameters,
  });
  renderWithCanvas(<ConfigScreen ctx={ctx} />, ctx);
  // The language list, the glossaries and the roles land inside act
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return updatePluginParameters;
}

const saveButton = () => screen.getByRole('button', { name: 'Save' });
const isSaveOff = () => saveButton().getAttribute('aria-disabled') === 'true';

/** The text of the tooltip of a button disabled with a reason. */
async function disabledReason(button: HTMLElement) {
  expect(button.getAttribute('aria-disabled')).toBe('true');
  act(() => button.focus());
  return (await screen.findByRole('tooltip')).textContent;
}

describe('ConfigScreen, locale regional mappings', () => {
  beforeEach(() => stubDeepL(DEEPL_TARGETS));
  afterEach(() => vi.unstubAllGlobals());

  it('turns Save on to confirm the suggestions, and saves them', async () => {
    const update = await renderScreen(['it', 'en-AU', 'es-MX']);
    expect(isSaveOff()).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0].deeplLocales).toEqual({
      'en-AU': 'en-GB',
      'es-MX': 'es-419',
    });
  });

  it('leaves Save off when there is nothing to confirm', async () => {
    await renderScreen(['it', 'en', 'fr-CA']);
    expect(isSaveOff()).toBe(true);
  });

  it('leaves Save off for confirmed picks and locales that left the project', async () => {
    await renderScreen(['en-AU'], { 'en-AU': 'en-US', 'es-MX': 'es-419' });
    expect(isSaveOff()).toBe(true);
  });

  it('leaves Save off for another vendor when a locale with a pick left the project', async () => {
    await renderScreen(['en'], { 'en-AU': 'en-GB' }, undefined, 'openai');
    expect(isSaveOff()).toBe(true);
  });

  it('leaves Save off for the style rules of a removed locale, and on once one changes', async () => {
    const update = await renderScreen(['it', 'en-US'], undefined, {
      it: 'deleted',
      fr: 's-fr',
    });
    expect(isSaveOff()).toBe(true);
    // The pick isn't in the account: clear it
    const field = screen.getByLabelText('Style rules for Italian');
    fireEvent.keyDown(field, { key: 'Backspace', keyCode: 8 });
    expect(isSaveOff()).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0].deeplStyles).toEqual({});
  });

  it('blocks Save, and says why, while picked style rules can’t be used', async () => {
    await renderScreen(['it', 'en-AU'], undefined, { it: 'deleted' });
    // The suggestion for en-AU is there to save, but the list is gone
    expect(isSaveOff()).toBe(true);
    expect(await disabledReason(saveButton())).toBe(
      "DeepL can't use the style rules for Italian. Pick others or clear them first.",
    );
    const field = screen.getByLabelText('Style rules for Italian');
    fireEvent.keyDown(field, { key: 'Backspace', keyCode: 8 });
    expect(isSaveOff()).toBe(false);
  });

  it('doesn’t block Save when the style rules can’t load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 503 })),
    );
    await renderScreen(['it', 'en-AU'], undefined, { it: 's-it' });
    expect(isSaveOff()).toBe(false);
  });

  it('keeps a confirmed pick when DeepL adds the exact variant', async () => {
    stubDeepL([...DEEPL_TARGETS, 'en-AU']);
    await renderScreen(['en-AU'], { 'en-AU': 'en-GB' });
    expect(isSaveOff()).toBe(true);
    expect(
      screen.getByLabelText('Translate English (Australia) as'),
    ).toBeInTheDocument();
    expect(screen.getByText('English (United Kingdom)')).toBeInTheDocument();
  });
});
