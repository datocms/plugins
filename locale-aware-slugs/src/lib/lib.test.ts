import { describe, expect, it, vi } from 'vitest';
import { locateField } from './fieldLocation';
import { generateSlug } from './generateSlug';
import { isNonLatinAllowed, isNonLatinLocale } from './slugFormat';

const custom = (custom_pattern: string) => ({
  slug_format: { custom_pattern },
});
const webpageSlug = { slug_format: { predefined_pattern: 'webpage_slug' } };

describe('isNonLatinAllowed', () => {
  it.each([
    ['no pattern', {}, true],
    ['the webpage slug preset', webpageSlug, false],
    ['a Unicode pattern', custom('\\A[\\p{L}\\p{M}\\p{N}-]+\\z'), true],
    ['a Japanese pattern', custom('\\A[\\p{Han}a-z0-9-]+\\z'), false],
    ['a Latin pattern', custom('^[a-z/]+$'), false],
    ['a pattern JavaScript cannot run', custom('\\A[[:alpha:]]+\\z'), false],
  ])('reads %s', (_, validators, expected) => {
    expect(isNonLatinAllowed(validators)).toBe(expected);
  });
});

describe('isNonLatinLocale', () => {
  it.each([
    ['de-CH', false],
    ['sr-Latn', false],
    ['sr', true],
    ['ja', true],
  ])('%s: %s', (locale, expected) => {
    expect(isNonLatinLocale(locale)).toBe(expected);
  });
});

describe('locateField', () => {
  const locales = ['en', 'de'];

  it.each([
    ['slug', false, 'en', 'title', 'title.en'],
    ['slug.de', true, 'de', 'title', 'title.de'],
    ['content.0.slug', false, 'en', 'content.0.title', 'content.0.title.en'],
    ['content.de.0.slug', false, 'de', 'content.de.0.title', null],
  ])('%s', (path, isLocalized, locale, plainPath, localizedPath) => {
    const location = locateField(path, isLocalized, locales);

    expect(location.locale).toBe(locale);
    expect(location.siblingPath('title', false)).toBe(plainPath);
    if (localizedPath) {
      expect(location.siblingPath('title', true)).toBe(localizedPath);
    }
  });
});

describe('generateSlug', () => {
  const options = {
    title: 'Привет',
    locale: 'ru',
    validators: {},
    shouldKeepNonLatin: true,
    customReplacements: [],
  };

  it('keeps the script only where the field accepts it', () => {
    expect(generateSlug(options)).toBe('привет');
    expect(generateSlug({ ...options, validators: webpageSlug })).toBe(
      'privet',
    );
    expect(
      generateSlug({
        ...options,
        title: '東京',
        locale: 'ja',
        validators: webpageSlug,
      }),
    ).toBe('');
  });

  it('gives an empty slug when something goes wrong', () => {
    const consoleError = vi.spyOn(console, 'error').mockReturnValue();
    const options = {
      title: 'Title',
      validators: {},
      shouldKeepNonLatin: false,
      customReplacements: [],
    };

    expect(generateSlug({ ...options, locale: 'not a locale' })).toBe('');
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });

  it('limits a replacement to its languages', () => {
    const customReplacements = [
      { find: 'C++', replaceWith: 'cpp', locales: [] },
      { find: 'Tag', replaceWith: 'day', locales: ['de', 'ru'] },
    ];
    const title = 'C++ Tag';

    expect(
      generateSlug({ ...options, title, locale: 'de', customReplacements }),
    ).toBe('cpp-day');
    expect(
      generateSlug({ ...options, title, locale: 'en', customReplacements }),
    ).toBe('cpp-tag');
  });
});
