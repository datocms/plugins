import { describe, expect, it } from 'vitest';
import { isStyleForTarget, isStyleNotFound } from './DeepLStyles';

// What DeepL answered for each pair (2026-12)
describe('isStyleForTarget', () => {
  it.each([
    ['en', 'en', true],
    ['en', 'en-GB', true],
    ['en', 'EN-US', true],
    ['de', 'de-CH', true],
    ['en-GB', 'en-GB', true],
    ['en-GB', 'en', false],
    ['en-GB', 'en-US', false],
    ['en', 'fr', false],
  ])('a %s list for %s: %s', (language, target, expected) => {
    expect(isStyleForTarget(language, target)).toBe(expected);
  });
});

describe('isStyleNotFound', () => {
  it('recognizes the answers of DeepL', () => {
    expect(
      isStyleNotFound(
        'Bad request. Reason: Style Rules 4313bfea not found for language EN',
      ),
    ).toBe(true);
    expect(isStyleNotFound("Value for 'style_id' not supported.")).toBe(true);
    expect(isStyleNotFound("Value for 'source_lang' not supported.")).toBe(
      false,
    );
  });
});
