/**
 * A regex source and its replacement. Patterns see the lowercase NFC title,
 * run with the `u` flag, and must not contain capturing groups.
 */
export type Rule = readonly [pattern: string, replacement: string];

/** One rule per letter: `letters('abc', 'x y z')` maps a → x, b → y, c → z. */
const letters = (from: string, to: string): Rule[] => {
  const replacements = to.split(' ');

  return [...from].map((letter, index) => [letter, replacements[index]]);
};

/** Rules for every language. Accented letters that Unicode can decompose need none. */
export const baseRules: readonly Rule[] = [
  ['ß', 'ss'],
  ['æ', 'ae'],
  ['œ', 'oe'],
  ['ø', 'o'],
  ['[đðɗ]', 'd'],
  ['þ', 'th'],
  ['ł', 'l'],
  ['ħ', 'h'],
  ['ı', 'i'],
  ['ŋ', 'ng'],
  ['ŧ', 't'],
  ['[əɛǝ]', 'e'],
  ['ɔ', 'o'],
  ['ɓ', 'b'],
  ['ƙ', 'k'],
  ['[™℠]', ' '],
  // don't → dont
  ["(?<=[\\p{L}\\p{N}])['’ʼʻ](?=\\p{L})", ''],
  // u.s.a. → usa
  [
    '(?<=(?<![\\p{L}\\p{N}])\\p{L}(?:\\.\\p{L})*)\\.(?=\\p{L}(?![\\p{L}\\p{N}]))',
    '',
  ],
];

/** Splits l'été → l-ete, but not levi's → levis. */
const elision: Rule = ["(?<=\\p{L})['’](?!s(?!\\p{L}))", ' '];

/**
 * Where a language differs from the base rules. Keys are BCP 47 tags; a
 * regional tag falls back to its parents. Each choice follows what local news
 * sites do in their URLs, sampled in December 2026.
 */
export const localeRules: Readonly<Record<string, readonly Rule[]>> = {
  // l·l is one letter pair: col·lecció → colleccio
  ca: [['(?<=l)[·•](?=l)', '']],
  da: [
    ['ø', 'oe'],
    ['å', 'aa'],
  ],
  de: [
    ['ä', 'ae'],
    ['ö', 'oe'],
    ['ü', 'ue'],
  ],
  fr: [elision],
  it: [elision],
  sr: [['đ', 'dj']],
};

/** Vowels and voiced consonants, before which Greek αυ and ευ sound like av and ev. */
const greekVoiced = '(?=[αβγδεζηιλμνορυω])';
// An apostrophe inside a word doesn't start a new one: об'єкт
const wordStart = "(?<!\\p{L}['’ʼ]?)";

/**
 * Romanization for every language, skipped when a slug keeps its script. Text
 * arrives without Greek accents. Cyrillic follows Russian sites, Greek the UN
 * system, Georgian the national one, and Armenian a simplified BGN/PCGN.
 */
export const baseRomanization: readonly Rule[] = [
  ...letters(
    'абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
    'a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch  y  e yu ya',
  ),
  ...letters('іїєґўјљњћђџѓќѕ', 'i i ye g u j lj nj c dj dz gj kj dz'),
  ...letters('әғқңөұүһ', 'a g q ng o u u h'),
  [`αυ${greekVoiced}`, 'av'],
  ['αυ', 'af'],
  [`ευ${greekVoiced}`, 'ev'],
  ['ευ', 'ef'],
  [`ηυ${greekVoiced}`, 'iv'],
  ['ηυ', 'if'],
  ['ου', 'ou'],
  [`${wordStart}μπ`, 'b'],
  ['γγ', 'ng'],
  ['γ(?=[ξχ])', 'n'],
  ...letters(
    'αβγδεζηθικλμνξοπρσςτυφχψωϊϋ',
    'a v g d e z i th i k l m n x o p r s s t y f ch ps o i y',
  ),
  ...letters(
    'აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ',
    'a b g d e v z t i k l m n o p zh r s t u p k gh q sh ch ts dz ts ch kh j h',
  ),
  ['ու', 'u'],
  [`${wordStart}և`, 'yev'],
  [`${wordStart}ե`, 'ye'],
  [`${wordStart}ո(?!վ)`, 'vo'],
  ...letters(
    'աբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆև',
    'a b g d e z e y t zh i l kh ts k h dz gh ch m y n sh o ch p j r s v t r ts v p k o f ev',
  ),
];

/**
 * Where a language's romanization differs from the shared one. Ukrainian and
 * Bulgarian follow their official systems, because local sites disagree.
 */
export const localeRomanization: Readonly<Record<string, readonly Rule[]>> = {
  be: [
    ['г', 'h'],
    ['ё', 'yo'],
    ['х', 'kh'],
  ],
  bg: [
    [`${wordStart}българия(?!\\p{L})`, 'bulgaria'],
    ['ия(?!\\p{L})', 'ia'],
    ['щ', 'sht'],
    ['ъ', 'a'],
    ['ь', 'y'],
  ],
  mk: letters('џ', 'dj'),
  sr: letters('жцчш', 'z c c s'),
  uk: [
    ['(?<=з)г', 'gh'],
    ...letters('гихщ', 'h y kh shch'),
    [`${wordStart}є`, 'ye'],
    [`${wordStart}ї`, 'yi'],
    [`${wordStart}й`, 'y'],
    [`${wordStart}ю`, 'yu'],
    [`${wordStart}я`, 'ya'],
    ...letters('єїйюя', 'ie i i iu ia'),
  ],
};
