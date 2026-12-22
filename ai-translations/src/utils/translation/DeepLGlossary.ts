/**
 * DeepLGlossary.ts
 * ------------------------------------------------------
 * Utilities for resolving which DeepL glossary id to use for a given
 * source→target language pair based on plugin configuration.
 */

import {
  type DeepLLocaleChoices,
  effectiveVariant,
  toDeepLSource,
  toDeepLTarget,
} from './DeepLMap';

/**
 * Minimum params shape needed for glossary resolution.
 * This avoids importing the full ctxParamsType and allows for flexibility.
 */
interface GlossaryParams {
  /** Default glossary ID applied to all translations. */
  deeplGlossaryId?: string;
  /** Per-pair glossary mappings in user-defined format. */
  deeplGlossaryPairs?: string;
  /** The DeepL language picked for each project locale. */
  deeplLocales?: DeepLLocaleChoices;
}

/**
 * Parses a user-provided mapping of glossary ids by language pair.
 *
 * Accepts lines in the following flexible formats (case-insensitive):
 *   EN-\>DE=gls-abc123
 *   en-us -\> pt-br : gls-xyz789
 *   fr→it gls-123
 *   *-\>pt-BR=gls-777        (any source to target)
 *   pt-BR=gls-777           (shorthand for *-\>pt-BR)
 * Delimiters supported between pair and id: '=', ':', whitespace.
 *
 * @param input - Optional mapping text entered by the user.
 * @returns A normalized map keyed as "SRC:TGT" (uppercased) to glossary id.
 */
export function parseGlossaryMap(input?: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!input) return map;
  const lines = String(input)
    .split(/\r?\n|[;,]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    // Split into pair and id
    const m = line.match(
      /^(.*?)\s*(?:=|:|\s)\s*((?:gls-)?[A-Za-z0-9_-]+)\s*$/i,
    );
    if (!m) continue;
    const pair = m[1].replace(/\s/g, '');
    const id = m[2];
    // Normalize arrow separators
    let arrow = pair.replace(/–|—|→|⇒/g, '->');
    // Shorthand: if only a single token (assume target-only), rewrite as *->TOKEN
    if (!arrow.includes('->')) arrow = `*->${arrow}`;
    const [rawSrc, rawTgt] = arrow.split(/->/);
    if (!rawSrc || !rawTgt) continue;
    // Store both raw key and uppercased DeepL-code key for robustness.
    const keyRaw = `${rawSrc}:${rawTgt}`.toUpperCase();
    map[keyRaw] = id;
  }
  return map;
}

/**
 * Resolves the glossary id to use for the pair (fromLocale → toLocale),
 * trying per-pair mappings first and falling back to the default id when no
 * mapping matches. The default is not checked against the pair here:
 * DeepLProvider validates every glossary against the request's languages and
 * skips one whose languages don't match, so a single-pair default glossary
 * only takes effect for its own pair.
 * Keys in the mapping may use Dato locales (e.g., en-US-\>pt-BR) or DeepL
 * codes, with or without the variant (e.g., EN-\>PT-BR, EN-\>PT). The most
 * specific key wins.
 *
 * @param params - Plugin params object containing `deeplGlossaryId` and `deeplGlossaryPairs`.
 * @param fromLocale - Source locale (DatoCMS code), or undefined when unknown.
 * @param toLocale - Target locale (DatoCMS code).
 * @returns The resolved glossary id for this translation pair, if any.
 */
export function resolveGlossaryId(
  params: GlossaryParams | null | undefined,
  fromLocale: string | undefined,
  toLocale: string,
): string | undefined {
  const defaultId = params?.deeplGlossaryId;
  const rawMap = params?.deeplGlossaryPairs;
  if (!rawMap && !defaultId) return undefined;

  const map = parseGlossaryMap(rawMap);
  const target = toDeepLTarget(toLocale, params?.deeplLocales);
  // From the most specific code to the base language
  const targets = [
    toLocale.toUpperCase(),
    target,
    effectiveVariant(target).toUpperCase(),
    target.split('-')[0],
    // The code of the project, where DeepL has another ("no" is NB)
    toLocale.split('-')[0].toUpperCase(),
  ];
  const sources = fromLocale
    ? [
        fromLocale.toUpperCase(),
        effectiveVariant(toDeepLSource(fromLocale)).toUpperCase(),
        toDeepLSource(fromLocale),
        fromLocale.split('-')[0].toUpperCase(),
      ]
    : [];

  const keys = [
    ...sources.flatMap((source) => targets.map((code) => `${source}:${code}`)),
    // Any source → this target, then this source → any target
    ...targets.map((code) => `*:${code}`),
    ...sources.map((source) => `${source}:*`),
  ];
  const matched = keys.find((key) => map[key]);
  if (matched) return map[matched];

  // No mapping matched: fall back to the default glossary.
  return defaultId || undefined;
}
