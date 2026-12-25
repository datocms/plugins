import { describe, expect, it } from 'vitest';
import { slugify } from './index.ts';

const locales = `
  af am ar ar-EG az be bg bn bs ca cs cy da de de-AT de-CH el en en-GB eo es
  es-419 et eu fa fi fil fo fr fr-CA ga gl gu he hi hr hu hy id is it ja ka kk
  km kn ko ku ky lb lo lt lv mk ml mn mr ms mt my nb ne nl nn no pa pl ps pt
  pt-BR ro ru sk sl so sq sr sr-Cyrl sr-Latn sv sw ta te tg th tk tr tt uk ur
  uz vi xh yi yo zh zh-CN zh-Hans zh-Hant-TW zu
`
  .trim()
  .split(/\s+/);

const titles = {
  empty: '',
  spaces: ' \t\n\u00a0\u3000 ',
  punctuation: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~ «»„“”‚‘’…–—·•¿¡§€£¥№™',
  emoji: 'a 👩‍👩‍👧‍👦 b 🇩🇪 c 👍🏽 d ❤️',
  'lone surrogates': 'a \ud83d b \udc4d c',
  'control and zero-width characters': 'a\u0000b\u0007c\u200bd\u200de\ufefff',
  'right-to-left marks': '\u202babc\u202c \u200fשלום\u200e',
  'stacked marks': `Z${'\u0301\u0327\u0488'.repeat(50)}algo`,
  'leading mark': '\u0301abc',
  compatibility: 'ﬁ Ⅳ ½ ² ℡ ㎏ ㍿ Ｆｕｌｌ 𝐁𝐨𝐥𝐝 ⓐ',
  'every script at once': 'Aß Œ Ж Ї Ω ა Ա 東 カ 서 ع ש ก न த ಕ မ ខ አ ᏣᎳᎩ ᠮ ⵣ 𐍈',
  digits: '1.000.000,50 ١٢٣ १२३ 1’000 1 000 1\u202f000',
  code: "'; DROP TABLE x; -- <script>alert(1)</script> {{a}} %s $& $1",
};

// Text that means something in a regular expression or a replacement string
const replacements = [
  { find: 'C++', replaceWith: 'cpp' },
  { find: 'Wi-Fi', replaceWith: 'wifi' },
  { find: '(a|b)*[^c]{2}?', replaceWith: '$1' },
  { find: '\\p{L}\\', replaceWith: '\\' },
  { find: '^a$', replaceWith: '$&' },
  { find: ' ', replaceWith: '' },
  { find: '👍🏽', replaceWith: '👎' },
  { find: '\ud83d', replaceWith: '\udc4d' },
  { find: 'İ', replaceWith: 'ı' },
];

describe('unusual input', () => {
  it.each(Object.entries(titles))(
    '%s: valid slug in every locale',
    (...args) => {
      const [, title] = args;

      for (const locale of locales) {
        for (const customReplacements of [[], replacements]) {
          const options = { locale, customReplacements };

          expect(slugify(title, options)).toMatch(
            /^([a-z0-9]+(-[a-z0-9]+)*)?$/,
          );
          expect(
            slugify(title, { ...options, shouldKeepNonLatin: true }),
          ).toMatch(/^([\p{L}\p{M}\p{N}]+(-[\p{L}\p{M}\p{N}]+)*)?$/u);
        }
      }
    },
  );

  it.each([
    ['letters', 'a'],
    ['marks', '\u0301'],
    ['initials', 'a.'],
    ['numbers', '1.000'],
    ['apostrophes', "a'"],
    ['Greek', 'αυ'],
    ['spaces', ' '],
  ])('long run of %s: no slowdown', (_, text) => {
    const start = performance.now();

    slugify(text.repeat(5_000), { locale: 'de' });

    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
