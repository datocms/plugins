/** The title and alt text that one locale of the record ends up with */
export type LocaleCheck = {
  code: string;
  label: string;
  title: string | null;
  alt: string | null;
};

export type Summary = {
  tone: 'success' | 'warning' | 'danger';
  text: string;
};

/** The most locale names the summary lists before it counts them instead */
const MAX_NAMED_LOCALES = 3;

/** "Italian", "Italian and German", "Italian, German and French" */
function joinNames(names: string[]): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Where a value is missing, sized to the number of locales of the record */
function where(missing: string[], total: number): string {
  if (total === 1) {
    return '';
  }
  if (missing.length === total) {
    return total === 2 ? ' in both locales' : ` in all ${total} locales`;
  }
  if (missing.length <= MAX_NAMED_LOCALES) {
    return ` in ${joinNames(missing)}`;
  }
  return ` in ${missing.length} of ${total} locales`;
}

/**
 * One line that says which locales miss what. It names the locales when there
 * are few of them, and counts them when there are many.
 */
export function summarize(
  checks: LocaleCheck[],
  required: { title: boolean; alt: boolean },
): Summary {
  const total = checks.length;
  const missingTitle = checks.filter((c) => !c.title).map((c) => c.label);
  const missingAlt = checks.filter((c) => !c.alt).map((c) => c.label);

  if (missingTitle.length === 0 && missingAlt.length === 0) {
    return {
      tone: 'success',
      text:
        total > 1
          ? `Title and alt text set in all ${total} locales`
          : 'Title and alt text set',
    };
  }

  const tone =
    (required.title && missingTitle.length > 0) ||
    (required.alt && missingAlt.length > 0)
      ? 'danger'
      : 'warning';

  const sameLocales =
    missingTitle.length === missingAlt.length &&
    missingTitle.every((label, index) => label === missingAlt[index]);

  if (sameLocales) {
    return {
      tone,
      text: `Title and alt text missing${where(missingTitle, total)}`,
    };
  }

  const parts: string[] = [];
  if (missingTitle.length > 0) {
    parts.push(`Title missing${where(missingTitle, total)}`);
  }
  if (missingAlt.length > 0) {
    parts.push(`Alt text missing${where(missingAlt, total)}`);
  }

  return { tone, text: parts.join(' · ') };
}
