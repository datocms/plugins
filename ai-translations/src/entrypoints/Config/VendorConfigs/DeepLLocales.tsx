/**
 * DeepLLocales.tsx
 * The DeepL language of each project locale. The locales that DeepL has no
 * exact match for come first, each with a select that starts on the closest
 * variant; the others are facts, listed under them.
 */

import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import InfoList from 'datocms-react-ui/InfoList';
import { Page } from 'datocms-react-ui/Page';
import SelectInput from 'datocms-react-ui/SelectInput';
import { formatLocaleWithCode } from '../../../utils/localeUtils';
import {
  type DeepLLocaleChoices,
  type DeepLTarget,
  deepLLanguageName,
  effectiveVariant,
  resolveDeepLTarget,
} from '../../../utils/translation/DeepLMap';

/** The option that leaves the variant to DeepL: the base language. */
const defaultOption = (locale: string) => {
  const { code } = resolveDeepLTarget(locale);
  const variant = effectiveVariant(code);
  return {
    value: code,
    label:
      variant === code
        ? "DeepL's default"
        : `DeepL's default (${deepLLanguageName(variant)})`,
  };
};

const optionsOf = (locale: string, target: DeepLTarget) => [
  ...(target.match === 'default' ? [defaultOption(locale)] : []),
  ...target.variants.map((code) => ({
    value: code,
    label: deepLLanguageName(code),
  })),
];

/** What the list says about a locale with nothing to pick. */
const factOf = (target: DeepLTarget): string => {
  if (target.match === 'unsupported') return 'Not supported by DeepL';
  const name = deepLLanguageName(target.code);
  return target.match === 'base' ? `${name} (no regional variants)` : name;
};

interface DeepLLocalesProps {
  siteLocales: readonly string[];
  /** The picks in the form. */
  choices: DeepLLocaleChoices;
  /** The picks in the saved settings: a suggestion not in them is new. */
  savedChoices: DeepLLocaleChoices;
  onChange: (choices: DeepLLocaleChoices) => void;
  targets: readonly string[];
}

export default function DeepLLocales({
  siteLocales,
  choices,
  savedChoices,
  onChange,
  targets,
}: DeepLLocalesProps) {
  const rows = siteLocales.map((locale) => ({
    locale,
    target: resolveDeepLTarget(locale, choices, targets),
  }));
  const picks = rows.filter(({ target }) => target.variants.length > 0);
  const facts = rows.filter(({ target }) => target.variants.length === 0);

  /** Why the locale has a pick, and whether it still needs the user. */
  const noteOf = (locale: string, target: DeepLTarget) => {
    if (target.match === 'default') {
      return {
        hint: "This locale doesn't name a variant. Pick one if it matters.",
      };
    }
    if (target.match === 'exact' || target.match === 'override') {
      return { hint: `DeepL has ${formatLocaleWithCode(locale)}.` };
    }
    const message = `DeepL doesn't have ${formatLocaleWithCode(locale)}.`;
    return target.isChosen || savedChoices[locale]
      ? { hint: message }
      : {
          status: {
            tone: 'warning' as const,
            message: `${message} This is the closest match: save to confirm it, or pick another.`,
          },
        };
  };

  return (
    <Page.Section>
      <Page.SectionTitle>DeepL languages</Page.SectionTitle>
      {picks.map(({ locale, target }) => (
        <FieldWrapper
          key={locale}
          label={`Translate ${formatLocaleWithCode(locale)} as`}
          {...noteOf(locale, target)}
        >
          <SelectInput
            name={`deeplLocale-${locale}`}
            value={target.code}
            onChange={(next) => {
              if (next) onChange({ ...choices, [locale]: next });
            }}
            options={optionsOf(locale, target)}
            acceptValueNotIncludedInOptions={(value) => ({
              value,
              label: deepLLanguageName(value),
            })}
            clearable={false}
            isSearchable={false}
          />
        </FieldWrapper>
      ))}
      {facts.length > 0 && (
        <InfoList>
          {facts.map(({ locale, target }) => (
            <InfoList.Row key={locale} title={formatLocaleWithCode(locale)}>
              {factOf(target)}
            </InfoList.Row>
          ))}
        </InfoList>
      )}
    </Page.Section>
  );
}
