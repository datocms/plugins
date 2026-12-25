import { describe, expect, it } from 'vitest';
import { slugify } from './index.ts';

describe('slugify', () => {
  it.each([
    // The original request
    ['de', 'Über uns', 'ueber-uns'],
    ['de', 'ÜBER UNS', 'ueber-uns'],
    ['de', 'Über uns'.normalize('NFD'), 'ueber-uns'],
    ['de-CH', 'Über uns', 'ueber-uns'],
    ['de-AT', 'Straße & Größe', 'strasse-und-groesse'],
    ['de', 'STRAẞE', 'strasse'],
    // One word, several languages
    ['de', 'Müller', 'mueller'],
    ['fr', 'Müller', 'muller'],
    ['tr', 'Müller', 'muller'],
    ['en', 'Müller', 'muller'],
    // Other Latin-script languages
    ['da', 'Æblegrød på Ærø', 'aeblegroed-paa-aeroe'],
    ['nb', 'Blåbærsyltetøy', 'blabaersyltetoy'],
    ['sv', 'Smörgåsbord', 'smorgasbord'],
    ['fi', 'Hyvää yötä', 'hyvaa-yota'],
    ['is', 'Þjóðhátíð', 'thjodhatid'],
    ['fr', "L'été à Paris", 'l-ete-a-paris'],
    ['fr', 'Œuvre & cœur', 'oeuvre-et-coeur'],
    ['it', 'L’Europa è qui', 'l-europa-e-qui'],
    ['es', 'Año nuevo: ¿qué pasará?', 'ano-nuevo-que-pasara'],
    ['ca', 'Col·lecció', 'colleccio'],
    ['pt-BR', 'Promoção de verão', 'promocao-de-verao'],
    ['pl', 'Zażółć gęślą jaźń', 'zazolc-gesla-jazn'],
    ['cs', 'Příliš žluťoučký kůň', 'prilis-zlutoucky-kun'],
    ['hu', 'Őrült űrhajós', 'orult-urhajos'],
    ['ro', 'Știri și țări', 'stiri-si-tari'],
    ['tr', "Çığ & İstanbul'da IŞIK", 'cig-ve-istanbulda-isik'],
    ['az', 'Bakı & Gəncə', 'baki-ve-gence'],
    ['hr', 'Đakovo', 'dakovo'],
    ['sr-Latn', 'Đorđe', 'djordje'],
    ['vi', 'Đà Nẵng', 'da-nang'],
    // Romanized scripts
    ['ru', 'Привет, съезд', 'privet-sezd'],
    ['ru', 'Хорошая жизнь', 'horoshaya-zhizn'],
    ['uk', 'Київ, Згурський', 'kyiv-zghurskyi'],
    ['uk', "Єнакієве, Юрій, об'єкт", 'yenakiieve-yurii-obiekt'],
    ['bg', 'София, България', 'sofia-bulgaria'],
    ['bg', 'Щастие & Христо', 'shtastie-i-hristo'],
    ['sr', 'Ђорђе Чучковић', 'djordje-cuckovic'],
    ['mk', 'Скопје & Охрид', 'skopje-i-ohrid'],
    ['be', 'Мінск і Гродна', 'minsk-i-hrodna'],
    ['kk', 'Қазақстан әлемі', 'qazaqstan-alemi'],
    ['el', 'Αθήνα: ευχαριστώ, αύριο', 'athina-efcharisto-avrio'],
    ['el', 'Μπάλα, ουρανός, Όλυμπος', 'bala-ouranos-olympos'],
    ['ka', 'თბილისი', 'tbilisi'],
    ['hy', 'Երևան', 'yerevan'],
    ['hy', 'Հայաստան', 'hayastan'],
    ['en', 'Visit Москва', 'visit-moskva'],
    // Punctuation
    ['en', 'Don’t stop, we’re here', 'dont-stop-were-here'],
    ['en', 'Rock & Roll', 'rock-and-roll'],
    ['en', 'Q&A with AT&T', 'q-a-with-at-t'],
    ['de', 'H&M', 'h-m'],
    ['fr', "Les jeans Levi's", 'les-jeans-levis'],
    ['en', 'U.S.A. news', 'usa-news'],
    ['en', 'Brand™ 24/7 (Part 2)', 'brand-24-7-part-2'],
    ['en', 'A – B — C', 'a-b-c'],
    ['en', '50% off', '50-off'],
    // Numbers
    ['en', '1,000,000 tips', '1000000-tips'],
    ['en', 'Pi is 3.142', 'pi-is-3-142'],
    ['de', '1.000 Tipps', '1000-tipps'],
    ['de', '3,5 Millionen', '3-5-millionen'],
    ['de', 'Am 24.12.2026', 'am-24-12-2026'],
    ['de-CH', '1’000 Tipps', '1000-tipps'],
    ['fr', '1 000 trucs', '1-000-trucs'],
    ['fr', '1\u202f000 trucs', '1-000-trucs'],
    ['sv', '1\u00a0000 tips', '1-000-tips'],
    // Nothing to work with
    ['en', '', ''],
    ['en', '!!!', ''],
  ])('%s: %s → %s', (locale, title, expected) => {
    expect(slugify(title, { locale })).toBe(expected);
  });

  it.each([
    ['ja', '東京 2026', '', '東京-2026'],
    ['ar', 'مرحبا، كيف؟', '', 'مرحبا-كيف'],
    ['hi', 'नमस्ते दुनिया', '', 'नमस्ते-दुनिया'],
    ['fa', 'سلام دنیا', '', 'سلام-دنیا'],
    ['he', 'שלום עולם', '', 'שלום-עולם'],
    ['th', 'สวัสดีชาวโลก', '', 'สวัสดีชาวโลก'],
    ['ko', '서울 여행', '', '서울-여행'],
  ])(
    '%s: leaves %s empty, or keeps the script on request',
    (locale, title, empty, kept) => {
      expect(slugify(title, { locale })).toBe(empty);
      expect(slugify(title, { locale, shouldKeepNonLatin: true })).toBe(kept);
    },
  );

  it('keeps a script it could have romanized', () => {
    const options = { shouldKeepNonLatin: true };

    expect(slugify('Мой мир', { locale: 'ru', ...options })).toBe('мой-мир');
    expect(slugify('Καλημέρα', { locale: 'el', ...options })).toBe('καλημέρα');
    expect(slugify('Über uns', { locale: 'de', ...options })).toBe('ueber-uns');
  });

  it('shortens unspaced scripts between whole characters', () => {
    const options = { shouldKeepNonLatin: true };

    expect(slugify('東'.repeat(60), { locale: 'ja', ...options })).toBe(
      '東'.repeat(40),
    );
    expect(
      slugify('กี่'.repeat(9), { locale: 'th', maxLength: 10, ...options }),
    ).toBe('กี่'.repeat(3));
  });

  it('applies custom replacements first, longest match first', () => {
    const customReplacements = [
      { find: 'c', replaceWith: 'x' },
      { find: 'C++', replaceWith: 'cpp' },
      { find: 'Ü', replaceWith: 'y' },
    ];

    expect(slugify('C++ Über', { locale: 'de', customReplacements })).toBe(
      'cpp-yber',
    );
  });

  it('inserts custom replacements literally', () => {
    const customReplacements = [{ find: '$', replaceWith: '$&usd' }];

    expect(slugify('$ 5', { locale: 'en', customReplacements })).toBe('usd-5');
  });

  it.each([...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~', 'Wi-Fi'])(
    'accepts %s in a custom replacement',
    (find) => {
      const customReplacements = [{ find, replaceWith: 'ok' }];

      expect(slugify(`a ${find} b`, { locale: 'en', customReplacements })).toBe(
        'a-ok-b',
      );
    },
  );

  it('converts the letters of custom replacements', () => {
    const customReplacements = [{ find: 'str.', replaceWith: 'Straße' }];

    expect(slugify('Lange Str. 5', { locale: 'de', customReplacements })).toBe(
      'lange-strasse-5',
    );
  });

  it('cuts long slugs between words', () => {
    expect(slugify('one two three', { locale: 'en', maxLength: 9 })).toBe(
      'one-two',
    );
    expect(slugify('one two', { locale: 'en', maxLength: 7 })).toBe('one-two');
    expect(slugify('abcdefgh', { locale: 'en', maxLength: 4 })).toBe('abcd');
  });
});
