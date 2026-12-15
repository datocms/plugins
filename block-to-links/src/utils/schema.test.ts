import { describe, expect, it } from 'vitest';
import { uniqueApiKey } from './schema';

const taken =
  (...keys: string[]) =>
  (key: string) =>
    keys.includes(key);

describe('uniqueApiKey', () => {
  it('adds a letter when the key is taken', () => {
    expect(uniqueApiKey('hero', '_links', taken())).toEqual({
      apiKey: 'hero_links',
      attempt: 0,
    });
    expect(
      uniqueApiKey('hero', '_links', taken('hero_links', 'hero_links_a')),
    ).toEqual({ apiKey: 'hero_links_b', attempt: 2 });
  });

  it('never makes a key longer than 40 characters', () => {
    const base = 'a_very_long_api_key_that_uses_all__space';
    const first = uniqueApiKey(base, '_links', taken()).apiKey;
    const second = uniqueApiKey(base, '_links', taken(first)).apiKey;
    expect(first).toBe('a_very_long_api_key_that_uses_all_links');
    expect(second).toMatch(/_links_a$/);
    expect(second.length).toBeLessThanOrEqual(40);
  });
});
