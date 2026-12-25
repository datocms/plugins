/**
 * Compares the engine with common libraries on real title and URL pairs.
 * Usage: node run.ts <pairs.json>, with entries of { l: locale, site, t: title, slug }.
 */
import { readFileSync } from 'node:fs';
import sindre from '@sindresorhus/slugify';
import limax from 'limax';
import simov from 'slugify';
import speakingurl from 'speakingurl';
import { slugify as transliteration } from 'transliteration';
import { slugify as ours } from '../src/slugify/index.ts';

type Pair = { l: string; site: string; t: string; slug: string };

const engines: Record<string, (title: string, locale: string) => string> = {
  ours: (title, locale) => ours(title, { locale, maxLength: 1000 }),
  'CMS today': (title) => simov(title, { lower: true, strict: true }),
  'slugify+loc': (title, locale) =>
    simov(title, { lower: true, strict: true, locale }),
  sindresorhus: (title, locale) => sindre(title, { locale, decamelize: false }),
  translit: (title) => transliteration(title),
  speakingurl: (title, locale) => speakingurl(title, { lang: locale }),
  limax: (title, locale) => limax(title, { lang: locale }),
};
const names = Object.keys(engines);
const pairs: Pair[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const clean = (slug: string) => `-${slug.replace(/[^a-z0-9]+/g, '-')}-`;
const percent = (part: number, total: number) =>
  total ? `${((100 * part) / total).toFixed(1)}%` : 'n/a';

// 1. Words whose spelling depends on the rules, where at least one engine
//    produces the form the site really used.
const wordStats: Record<string, { total: number; hits: number[] }> = {};
const misses: Record<string, number> = {};
// 2. Whole titles that at least one engine turns into the site's exact slug.
const titleStats: Record<string, { total: number; hits: number[] }> = {};

const record = (
  stats: typeof wordStats,
  key: string,
  results: readonly boolean[],
) => {
  if (!results.some(Boolean)) return;
  stats[key] ??= { total: 0, hits: names.map(() => 0) };
  stats[key].total++;
  results.forEach((isHit, index) => {
    if (isHit) stats[key].hits[index]++;
  });
};

for (const { l, t, slug } of pairs) {
  const real = clean(slug);
  const words =
    t.match(/[\p{L}\p{N}]+(?:['’.,&/][\p{L}\p{N}]+)*/gu)?.filter((word) =>
      /[^a-z0-9]/i.test(word),
    ) ?? [];

  for (const word of new Set(words)) {
    const outputs = names.map((name) => clean(engines[name](word, l)));
    const results = outputs.map((o) => o.length > 3 && real.includes(o));
    record(wordStats, l, results);
    if (!results[0] && results.some(Boolean)) {
      const key = `${l}: ${word} → ours ${outputs[0]}, site ${outputs[results.indexOf(true)]}`;
      misses[key] = (misses[key] ?? 0) + 1;
    }
  }

  record(
    titleStats,
    l,
    names.map((name) => clean(engines[name](t, l)) === real),
  );
}

const print = (label: string, stats: typeof wordStats) => {
  console.log(`\n${label}\nlocale\tn\t${names.join('\t')}`);
  const all = { total: 0, hits: names.map(() => 0) };
  for (const [key, { total, hits }] of Object.entries(stats).sort()) {
    console.log([key, total, ...hits.map((h) => percent(h, total))].join('\t'));
    all.total += total;
    hits.forEach((h, index) => (all.hits[index] += h));
  }
  console.log(
    ['ALL', all.total, ...all.hits.map((h) => percent(h, all.total))].join('\t'),
  );
};

print('Words with special characters, as the site wrote them', wordStats);
print('Whole titles matching the site slug exactly', titleStats);
console.log('\nOur misses, most common first');
for (const [key, times] of Object.entries(misses)
  .sort(([, first], [, second]) => second - first)
  .slice(0, 60)) {
  console.log(times, key);
}

console.log('\nSpeed: titles per second');
for (const name of names) {
  const start = performance.now();
  for (const { l, t } of pairs) engines[name](t, l);
  console.log(name, Math.round((1000 * pairs.length) / (performance.now() - start)));
}
