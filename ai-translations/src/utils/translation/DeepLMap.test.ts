/**
 * Tests for DeepLMap.ts: project locales to DeepL source and target languages.
 */

import { describe, expect, it } from 'vitest';
import {
  areSameChoices,
  choicesToSave,
  DEEPL_TARGETS,
  deepLTargetNote,
  resolveDeepLTarget,
  toDeepLSource,
  toDeepLTarget,
} from './DeepLMap';

describe('toDeepLSource', () => {
  // DeepL answers 400 to a variant as source_lang
  it.each([
    ['en', 'EN'],
    ['en-GB', 'EN'],
    ['en-US', 'EN'],
    ['pt', 'PT'],
    ['pt-BR', 'PT'],
    ['zh-Hant', 'ZH'],
    ['es-419', 'ES'],
    ['no', 'NB'],
    ['ceb', 'CEB'],
  ])('sends %s as %s', (locale, code) => {
    expect(toDeepLSource(locale)).toBe(code);
  });
});

describe('resolveDeepLTarget', () => {
  it.each([
    ['en-GB', 'en-GB', 'exact'],
    ['En-gb', 'en-GB', 'exact'],
    ['fr-CA', 'fr-CA', 'exact'],
    ['es-419', 'es-419', 'exact'],
    ['de-CH', 'de-CH', 'exact'],
    ['it', 'it', 'exact'],
    ['yue', 'yue', 'exact'],
    // The same language under another code
    ['zh-Hant', 'zh-Hant', 'exact'],
    ['zh-TW', 'zh-Hant', 'exact'],
    ['zh-HK', 'zh-Hant', 'exact'],
    ['zh-Hant-HK', 'zh-Hant', 'exact'],
    ['zh-CN', 'zh-Hans', 'exact'],
    ['it-IT', 'it', 'exact'],
    ['no', 'nb', 'exact'],
    ['nb-NO', 'nb', 'exact'],
    ['fil', 'tl', 'exact'],
    // A base language stays as it is: DeepL picks the variant
    ['en', 'en', 'default'],
    ['pt', 'pt', 'default'],
    ['zh', 'zh', 'default'],
    // The closest variant
    ['en-AU', 'en-GB', 'closest'],
    ['en-001', 'en-GB', 'closest'],
    ['en-IE', 'en-GB', 'closest'],
    ['en-CA', 'en-US', 'closest'],
    ['es-MX', 'es-419', 'closest'],
    ['es-GQ', 'es-ES', 'closest'],
    ['pt-AO', 'pt-PT', 'closest'],
    ['fr-BE', 'fr-FR', 'closest'],
    ['de-AT', 'de-DE', 'closest'],
    // More detail than DeepL's tag
    ['en-Latn-US', 'en-US', 'exact'],
    ['zh-Hant-TW', 'zh-Hant', 'exact'],
    // Malformed
    ['en-AUSTRALIAN', 'en', 'base'],
    ['en-', 'en', 'base'],
    // No variants at all
    ['nl-BE', 'nl', 'base'],
    ['sr-Latn', 'sr', 'base'],
    // Never another language
    ['tlh', 'tlh', 'unsupported'],
    ['x', 'x', 'unsupported'],
  ])('maps %s to %s (%s)', (locale, code, match) => {
    expect(resolveDeepLTarget(locale)).toMatchObject({ code, match });
  });

  it('picks the same variant whatever the order of the list', () => {
    const reversed = [...DEEPL_TARGETS].reverse();
    for (const locale of ['en-AU', 'en-CA', 'es-MX', 'fr-BE', 'de-AT']) {
      expect(resolveDeepLTarget(locale, {}, reversed).code).toBe(
        resolveDeepLTarget(locale).code,
      );
    }
  });

  it('uses the pick of the user', () => {
    expect(resolveDeepLTarget('en', { en: 'en-GB' })).toMatchObject({
      code: 'en-GB',
      isChosen: true,
    });
    expect(toDeepLTarget('en-AU', { 'en-AU': 'en-US' })).toBe('EN-US');
  });

  it('keeps a pick, still changeable, once DeepL adds the exact variant', () => {
    const targets = [...DEEPL_TARGETS, 'en-AU'];
    const choices = { 'en-AU': 'en-GB' };
    expect(resolveDeepLTarget('en-AU', choices, targets)).toEqual({
      code: 'en-GB',
      match: 'override',
      variants: ['en-GB', 'en-US', 'en-AU'],
      isChosen: true,
    });
    expect(choicesToSave(['en-AU'], choices, targets)).toEqual(choices);
  });

  it('ignores a pick of another language', () => {
    expect(resolveDeepLTarget('en-AU', { 'en-AU': 'fr-FR' })).toMatchObject({
      code: 'en-GB',
      isChosen: false,
    });
  });
});

describe('choicesToSave', () => {
  it('saves the closest matches and the picked variants only', () => {
    expect(
      choicesToSave(['en', 'pt', 'en-AU', 'fr-CA', 'it', 'nl-BE'], {
        en: 'en-GB',
      }),
    ).toEqual({ en: 'en-GB', 'en-AU': 'en-GB' });
  });

  it('drops a pick that went back to the default, and removed locales', () => {
    expect(choicesToSave(['en'], { en: 'en', 'en-AU': 'en-US' })).toEqual({});
  });

  it('saves a variant that only the loaded list has', () => {
    const targets = [...DEEPL_TARGETS, 'en-AU'];
    const saved = choicesToSave(['en-AU'], {}, targets);
    expect(saved).toEqual({ 'en-AU': 'en-AU' });
    // The translation reads the built-in list, and the pick wins
    expect(toDeepLTarget('en-AU', saved)).toBe('EN-AU');
  });
});

describe('areSameChoices', () => {
  it('ignores the order of the locales', () => {
    expect(
      areSameChoices(
        { en: 'en-GB', pt: 'pt-BR' },
        { pt: 'pt-BR', en: 'en-GB' },
      ),
    ).toBe(true);
    expect(areSameChoices({ en: 'en-GB' }, { en: 'en-US' })).toBe(false);
    expect(areSameChoices({}, { en: 'en-US' })).toBe(false);
  });
});

describe('deepLTargetNote', () => {
  it('says nothing for exact matches, unnamed defaults or other providers', () => {
    expect(
      deepLTargetNote(['en-GB', 'it', 'zh-TW', 'fr'], { vendor: 'deepl' }),
    ).toBeUndefined();
    expect(deepLTargetNote(['en-AU'], { vendor: 'openai' })).toBeUndefined();
  });

  it('warns about a match that nobody confirmed', () => {
    expect(deepLTargetNote(['en-AU', 'es-MX'], { vendor: 'deepl' })).toEqual({
      message:
        'DeepL writes English (Australia) [en-AU] as English (United Kingdom) [en-GB] and Spanish (Mexico) [es-MX] as Spanish (Latin America) [es-419].',
      isWarning: true,
    });
  });

  it('only informs once the match is saved, or for a base language', () => {
    expect(
      deepLTargetNote(['en-AU', 'en'], {
        vendor: 'deepl',
        deeplLocales: { 'en-AU': 'en-GB' },
      }),
    ).toEqual({
      message:
        'DeepL writes English (Australia) [en-AU] as English (United Kingdom) [en-GB] and English [en] as English (United States) [en-US].',
      isWarning: false,
    });
  });

  it("doesn't warn about a region that the user can't pick", () => {
    expect(deepLTargetNote(['nl-BE'], { vendor: 'deepl' })).toEqual({
      message: 'DeepL writes Dutch (Belgium) [nl-BE] as Dutch [nl].',
      isWarning: false,
    });
  });

  it('reports a pick that differs from the exact variant', () => {
    expect(
      deepLTargetNote(['pt-BR'], {
        vendor: 'deepl',
        deeplLocales: { 'pt-BR': 'pt-PT' },
      }),
    ).toEqual({
      message:
        'DeepL writes Portuguese (Brazil) [pt-BR] as Portuguese (Portugal) [pt-PT].',
      isWarning: false,
    });
  });

  it('names the languages that DeepL lacks', () => {
    expect(deepLTargetNote(['tlh'], { vendor: 'deepl' })).toEqual({
      message: "DeepL doesn't support Klingon [tlh].",
      isWarning: true,
    });
  });
});
