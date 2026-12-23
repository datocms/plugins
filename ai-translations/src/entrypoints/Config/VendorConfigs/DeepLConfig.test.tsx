import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropFocus } from '@/test/dropFocus';
import { renderWithCanvas } from '@/test/renderWithCanvas';
import { DEEPL_TARGETS } from '@/utils/translation/DeepLMap';
import type { DeepLFormalitySetting } from '@/utils/translation/DeepLSettings';
import DeepLConfig from './DeepLConfig';
import { useDeepLStyles } from './useDeepLStyles';

type Saved = {
  deeplApiKey?: string;
  deeplUseFree?: boolean;
  deeplGlossaryId?: string;
  deeplGlossaryPairs?: string;
  deeplLocales?: Record<string, string>;
  deeplStyles?: Record<string, string>;
};

const GLOSSARIES = [
  {
    glossary_id: 'g-1',
    name: 'Marketing',
    dictionaries: [{ source_lang: 'en', target_lang: 'it', entry_count: 12 }],
  },
];

const STYLES = [
  { style_id: 's-gb', name: 'House style', language: 'en-GB' },
  { style_id: 's-it', name: 'Stile', language: 'it' },
];

/** The settings state of the config screen, around the DeepL settings. */
function Harness({
  saved,
  notice = vi.fn(),
  siteLocales = ['en', 'it'],
}: {
  saved: Saved;
  notice?: (message: string) => unknown;
  siteLocales?: string[];
}) {
  const [deeplApiKey, setDeeplApiKey] = useState(saved.deeplApiKey ?? '');
  const [deeplUseFree, setDeeplUseFree] = useState(saved.deeplUseFree ?? false);
  const [deeplFormality, setDeeplFormality] =
    useState<DeepLFormalitySetting>('default');
  const [preserve, setPreserve] = useState(true);
  const [ignoreTags, setIgnoreTags] = useState('notranslate,ph');
  const [nonSplittingTags, setNonSplittingTags] = useState('');
  const [splittingTags, setSplittingTags] = useState('');
  const [glossaryId, setGlossaryId] = useState(saved.deeplGlossaryId ?? '');
  const [glossaryPairs, setGlossaryPairs] = useState(
    saved.deeplGlossaryPairs ?? '',
  );

  const [locales, setLocales] = useState(saved.deeplLocales ?? {});
  const [styles, setStyles] = useState(saved.deeplStyles ?? {});
  const loadedDeeplStyles = useDeepLStyles(deeplApiKey, deeplUseFree);

  return (
    <DeepLConfig
      deeplApiKey={deeplApiKey}
      setDeeplApiKey={setDeeplApiKey}
      deeplUseFree={deeplUseFree}
      setDeeplUseFree={setDeeplUseFree}
      deeplFormality={deeplFormality}
      setDeeplFormality={setDeeplFormality}
      deeplPreserveFormatting={preserve}
      setDeeplPreserveFormatting={setPreserve}
      deeplIgnoreTags={ignoreTags}
      setDeeplIgnoreTags={setIgnoreTags}
      deeplNonSplittingTags={nonSplittingTags}
      setDeeplNonSplittingTags={setNonSplittingTags}
      deeplSplittingTags={splittingTags}
      setDeeplSplittingTags={setSplittingTags}
      deeplGlossaryId={glossaryId}
      setDeeplGlossaryId={setGlossaryId}
      deeplGlossaryPairs={glossaryPairs}
      setDeeplGlossaryPairs={setGlossaryPairs}
      deeplLocales={locales}
      setDeeplLocales={setLocales}
      savedDeeplLocales={saved.deeplLocales ?? {}}
      deeplTargets={DEEPL_TARGETS}
      deeplStyles={styles}
      setDeeplStyles={setStyles}
      loadedDeeplStyles={loadedDeeplStyles}
      siteLocales={siteLocales as [string, ...string[]]}
      notice={notice}
    />
  );
}

/** DeepL through the CORS proxy: the glossary list and the test request. */
function stubDeepL(translateBody: unknown) {
  const fetchMock = vi.fn(async (url: string) => {
    const body = url.includes(encodeURIComponent('/v3/glossaries'))
      ? { glossaries: GLOSSARIES }
      : url.includes(encodeURIComponent('/v3/style_rules'))
        ? { style_rules: STYLES }
        : translateBody;
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/**
 * Waits until every request has answered and the glossary list has settled,
 * so the state updates of the glossary hook land inside act.
 */
async function requestsSettled(fetchMock: ReturnType<typeof stubDeepL>) {
  await waitFor(() =>
    expect(
      fetchMock.mock.settledResults.every(
        (result) => result.type !== 'incomplete',
      ),
    ).toBe(true),
  );
  // The hook reads the body, then sets its state
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function apiKeyInput() {
  return screen.getByLabelText(/^API key/);
}

function testButton() {
  return screen.getByRole('button', { name: 'Test API key' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DeepLConfig', () => {
  it('turns on the Free endpoint for a key ending in :fx, and says why', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(<Harness saved={{}} />);

    const freeSwitch = screen.getByRole('checkbox', {
      name: /^Key from the DeepL Free plan/,
    }) as HTMLInputElement;
    expect(freeSwitch.checked).toBe(false);

    fireEvent.change(apiKeyInput(), { target: { value: 'secret:fx' } });

    expect(freeSwitch.checked).toBe(true);
    expect(
      screen.getByText(
        'Turned on because the key ends in :fx, like the keys of the Free plan.',
      ),
    ).toBeInTheDocument();
    await requestsSettled(fetchMock);
  });

  it('explains why the key cannot be tested without a key', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(<Harness saved={{}} />);

    const button = testButton();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    act(() => button.focus());

    expect((await screen.findByRole('tooltip')).textContent).toBe(
      'Enter a DeepL API key first.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tells a working key with a toast', async () => {
    const fetchMock = stubDeepL({ translations: [{ text: 'Hallo Welt' }] });
    const notice = vi.fn();
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'secret' }} notice={notice} />,
    );

    fireEvent.click(testButton());

    // A passed test is a finished action: a toast, not a callout.
    await waitFor(() =>
      expect(notice).toHaveBeenCalledWith('The DeepL API key works.'),
    );
    expect(screen.queryByText(/API key works/)).not.toBeInTheDocument();
    const translateCall = fetchMock.mock.calls.find(([url]) =>
      url.includes(encodeURIComponent('https://api.deepl.com/v2/translate')),
    );
    expect(translateCall).toBeDefined();
  });

  it('gives the focus back to the button once the test ends', async () => {
    const fetchMock = stubDeepL({ translations: [{ text: 'Hallo Welt' }] });
    const notice = vi.fn();
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'secret' }} notice={notice} />,
    );

    act(() => testButton().focus());
    fireEvent.click(testButton());
    expect(testButton()).toHaveAttribute('aria-busy', 'true');
    dropFocus();

    await waitFor(() => expect(notice).toHaveBeenCalledTimes(1));
    expect(testButton()).not.toHaveAttribute('aria-busy');
    expect(document.activeElement).toBe(testButton());
    await requestsSettled(fetchMock);
  });

  it('shows a rejected key as the error of the field, until the key changes', async () => {
    const fetchMock = stubDeepL({ message: 'Forbidden' });
    renderWithCanvas(<Harness saved={{ deeplApiKey: 'secret' }} />);

    fireEvent.click(testButton());

    await waitFor(() =>
      expect(apiKeyInput().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(
      screen.getByText(
        "DeepL rejected the API key. Check that it's the right key.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(apiKeyInput(), { target: { value: 'other' } });

    expect(apiKeyInput().getAttribute('aria-invalid')).not.toBe('true');
    expect(
      screen.queryByText(
        "DeepL rejected the API key. Check that it's the right key.",
      ),
    ).not.toBeInTheDocument();
    await requestsSettled(fetchMock);
  });

  it('keeps the tag handling and the glossaries closed at first', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(<Harness saved={{ deeplApiKey: 'secret' }} />);

    expect(screen.queryByRole('textbox', { name: /^Ignored tags/ })).toBeNull();
    expect(screen.queryByText('Default glossary')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Tag handling/ }));

    expect(
      (
        screen.getByRole('textbox', {
          name: /^Ignored tags/,
        }) as HTMLInputElement
      ).value,
    ).toBe('notranslate,ph');
    // An emptied list is saved empty and sends no tags: the hint names the
    // default, and no placeholder can pass for it.
    const ignored = screen.getByRole('textbox', { name: /^Ignored tags/ });
    expect(ignored).not.toHaveAttribute('placeholder');
    expect(ignored).toHaveAccessibleDescription(/Default: notranslate, ph\.$/);
    await requestsSettled(fetchMock);
  });

  it('shows a failed glossary load once, on the default glossary', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: 'Forbidden' }), {
            status: 403,
          }),
      ),
    );
    renderWithCanvas(<Harness saved={{ deeplApiKey: 'secret' }} />);

    fireEvent.click(screen.getByRole('button', { name: /Glossaries/ }));

    expect(
      await screen.findAllByText(
        "Couldn't load the glossaries. Check the API key above.",
      ),
    ).toHaveLength(1);
    expect(
      screen.getByRole('combobox', { name: /^Default glossary/ }),
    ).toHaveAttribute('aria-invalid', 'true');
  });

  it('knows a saved default glossary that holds several language pairs', async () => {
    const fetchMock = vi.fn(
      async (_url: string) =>
        new Response(
          JSON.stringify({
            glossaries: [
              {
                glossary_id: 'g-multi',
                name: 'Brand terms',
                dictionaries: [
                  { source_lang: 'FR', target_lang: 'EN', entry_count: 3 },
                  { source_lang: 'FR', target_lang: 'IT', entry_count: 3 },
                ],
                creation_time: '2026-01-01T00:00:00Z',
              },
            ],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'secret', deeplGlossaryId: 'g-multi' }} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Glossaries/ }));

    expect(
      await screen.findByText('Brand terms (fr→en, fr→it, 6 entries)'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("This glossary isn't in your DeepL account."),
    ).toBeNull();
    expect(
      fetchMock.mock.calls.some(([url]) =>
        url.includes(encodeURIComponent('/v3/glossaries')),
      ),
    ).toBe(true);
  });

  it('opens the glossaries when the saved default glossary is not in the account', async () => {
    stubDeepL({});
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'secret', deeplGlossaryId: 'g-404' }} />,
    );

    expect(
      await screen.findByText("This glossary isn't in your DeepL account."),
    ).toBeInTheDocument();
    // The saved ID still shows, as it is
    expect(screen.getByText('g-404')).toBeInTheDocument();
  });

  it('asks to confirm the closest match of a locale that DeepL lacks', () => {
    renderWithCanvas(
      <Harness saved={{}} siteLocales={['en-AU', 'fr-CA', 'nl-BE', 'tlh']} />,
    );

    expect(
      screen.getByLabelText('Translate English (Australia) as'),
    ).toBeInTheDocument();
    expect(screen.getByText('English (United Kingdom)')).toBeInTheDocument();
    expect(screen.getByText(/save to confirm it/)).toBeInTheDocument();
    // The others have nothing to pick
    // DeepL has it: the same name on both sides
    expect(screen.getAllByText('French (Canada)')).toHaveLength(2);
    expect(screen.getByText('Dutch, no regional variants')).toBeInTheDocument();
    expect(screen.getByText('Not supported by DeepL')).toBeInTheDocument();
  });

  it('shows the saved variant without the warning', () => {
    renderWithCanvas(
      <Harness
        saved={{ deeplLocales: { 'en-AU': 'en-US', en: 'en-GB' } }}
        siteLocales={['en-AU', 'en']}
      />,
    );
    expect(screen.getByText('English (United States)')).toBeInTheDocument();
    expect(screen.getByText('English (United Kingdom)')).toBeInTheDocument();
    expect(screen.queryByText(/save to confirm it/)).not.toBeInTheDocument();
  });

  it('offers the style rules that fit what each locale is translated into', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(
      <Harness
        saved={{ deeplApiKey: 'k' }}
        siteLocales={['en', 'it', 'fr', 'en-US']}
      />,
    );
    await requestsSettled(fetchMock);
    fireEvent.click(screen.getByRole('button', { name: 'Style rules' }));

    // en is translated as DeepL's default, which can't take an en-GB list
    expect(
      screen.getByText(
        'For “House style”, translate this locale as English (United Kingdom) under Locale regional mappings.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Style rules for Italian'),
    ).toBeInTheDocument();
    // No list is for French
    expect(screen.queryByLabelText('Style rules for French')).toBeNull();
    // en-US is an exact match: it can't switch to en-GB
    expect(
      screen.queryByLabelText('Style rules for English (United States)'),
    ).toBeNull();
  });

  it('opens the style rules on a pick that no longer works', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(
      <Harness
        saved={{
          deeplApiKey: 'k',
          deeplStyles: { en: 's-gb', it: 'deleted' },
        }}
      />,
    );
    await requestsSettled(fetchMock);
    expect(
      screen.getByText(
        "“House style” is for English (United Kingdom), and this locale is translated as DeepL's default, English (United States).",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("These style rules aren't in your DeepL account."),
    ).toBeInTheDocument();
  });

  it('accepts a style of the picked variant', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(
      <Harness
        saved={{
          deeplApiKey: 'k',
          deeplLocales: { en: 'en-GB' },
          deeplStyles: { en: 's-gb' },
        }}
      />,
    );
    await requestsSettled(fetchMock);
    fireEvent.click(screen.getByRole('button', { name: 'Style rules' }));
    expect(
      screen.getByText('House style: English (United Kingdom)'),
    ).toBeInTheDocument();
    // Its style_id follows the name
    expect(screen.getByText('s-gb')).toBeInTheDocument();
    expect(screen.queryByText(/is for English \(United Kingdom\)/)).toBeNull();
  });

  it('keeps the picks in view when the style rules fail to load, and tries again', async () => {
    let isDown = true;
    const fetchMock = vi.fn(async (url: string) => {
      const isStyles = url.includes(encodeURIComponent('/v3/style_rules'));
      return new Response(
        JSON.stringify(isStyles ? { style_rules: STYLES } : { glossaries: [] }),
        { status: isStyles && isDown ? 503 : 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'k', deeplStyles: { it: 's-it' } }} />,
    );
    await requestsSettled(fetchMock);
    expect(
      screen.getByText("Couldn't load the style rules to check this one."),
    ).toBeInTheDocument();
    expect(screen.getByText('s-it')).toBeInTheDocument();

    isDown = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await requestsSettled(fetchMock);
    expect(screen.getByText('Stile: Italian')).toBeInTheDocument();
  });

  it('finds style rules by name or by ID', async () => {
    const fetchMock = stubDeepL({});
    renderWithCanvas(
      <Harness saved={{ deeplApiKey: 'k' }} siteLocales={['en-GB']} />,
    );
    await requestsSettled(fetchMock);
    fireEvent.click(screen.getByRole('button', { name: 'Style rules' }));
    const field = screen.getByLabelText(
      'Style rules for English (United Kingdom)',
    );
    const optionsFor = (text: string) => {
      fireEvent.change(field, { target: { value: text } });
      return screen.queryAllByRole('option');
    };
    expect(optionsFor('house')).toHaveLength(1);
    expect(optionsFor('s-gb')).toHaveLength(1);
    expect(optionsFor('nothing')).toHaveLength(0);
    expect(screen.getByText('No style rules found')).toBeInTheDocument();
  });

  it('counts the lists of other variants when there are many', async () => {
    const languages = ['en-GB', 'en-GB', 'en-US', 'en-US'];
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes(encodeURIComponent('/v3/style_rules'))
              ? {
                  style_rules: languages.map((language, index) => ({
                    style_id: `s-${index}`,
                    name: `List ${index}`,
                    language,
                  })),
                }
              : { glossaries: [] },
          ),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithCanvas(<Harness saved={{ deeplApiKey: 'k' }} />);
    await requestsSettled(fetchMock);
    fireEvent.click(screen.getByRole('button', { name: 'Style rules' }));
    expect(
      screen.getByText(
        'For 4 more lists, translate this locale as English (United Kingdom) or English (United States) under Locale regional mappings.',
      ),
    ).toBeInTheDocument();
  });
});
