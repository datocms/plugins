/**
 * DeepLStyles.tsx
 * The DeepL style rules of each project locale. A list is for one language,
 * so each locale offers only the lists that DeepL accepts for what it
 * translates into, and says when another variant would unlock more.
 */

import BlankSlate from 'datocms-react-ui/BlankSlate';
import Button from 'datocms-react-ui/Button';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import { Page } from 'datocms-react-ui/Page';
import SelectInput from 'datocms-react-ui/SelectInput';
import { useEffect, useState } from 'react';
import { formatApiKeyOptionLabel } from '../../../components/BulkTranslations/chipOption';
import { formatList, formatLocaleLabel } from '../../../utils/localeUtils';
import {
  type DeepLLocaleChoices,
  effectiveVariant,
  resolveDeepLTarget,
} from '../../../utils/translation/DeepLMap';
import {
  type DeepLStyleChoices,
  type DeepLStyleList,
  isStyleForTarget,
} from '../../../utils/translation/DeepLStyles';
import { type DeepLStylesState, useDeepLStyles } from './useDeepLStyles';

const rootOf = (code: string) => code.split('-')[0].toLowerCase();

/** The option of a list. Its ID tells apart two lists with the same name. */
const styleOption = ({ style_id, name, language }: DeepLStyleList) => ({
  value: style_id,
  label: `${name}: ${formatLocaleLabel(language)}`,
  code: style_id,
});

/** A project locale with style lists of its language. */
interface StyleRow {
  locale: string;
  /** The lists that DeepL accepts for the locale. */
  options: DeepLStyleList[];
  hint?: string;
  error?: string;
}

/**
 * The problem of a picked list, if any.
 *
 * @param picked - The list, or undefined when the account doesn't have it.
 * @param code - The DeepL language of the locale.
 */
const pickError = (
  picked: DeepLStyleList | undefined,
  code: string,
): string | undefined => {
  if (!picked) return "These style rules aren't in your DeepL account.";
  if (isStyleForTarget(picked.language, code)) return undefined;
  const variant = effectiveVariant(code);
  const written =
    variant === code
      ? formatLocaleLabel(code)
      : `DeepL's default, ${formatLocaleLabel(variant)}`;
  return `“${picked.name}” is for ${formatLocaleLabel(picked.language)}, and this locale is translated as ${written}.`;
};

/** The hint names this many lists, and counts them when there are more. */
const MAX_NAMED_LISTS = 3;

/** How to use the lists that are for another variant of the locale. */
const otherVariantHint = (others: DeepLStyleList[]): string => {
  const lists =
    others.length > MAX_NAMED_LISTS
      ? `${others.length} more lists`
      : formatList(others.map(({ name }) => `“${name}”`));
  const variants = [
    ...new Set(others.map(({ language }) => formatLocaleLabel(language))),
  ].join(' or ');
  return `For ${lists}, translate this locale as ${variants} under Locale regional mappings.`;
};

/**
 * The locales that can have style rules: the ones with a list of their
 * language, and the ones with a saved pick, which may be gone.
 *
 * @param siteLocales - The project's locales.
 * @param choices - The style picked for each locale.
 * @param localeChoices - The DeepL language picked for each locale.
 * @param targets - DeepL's target languages.
 * @param state - The lists of the DeepL account.
 * @returns One row per locale, with the problem of its pick if any.
 */
function styleRows(
  siteLocales: readonly string[],
  choices: DeepLStyleChoices,
  localeChoices: DeepLLocaleChoices,
  targets: readonly string[],
  { status, styles }: DeepLStylesState,
): StyleRow[] {
  // The picks still go out with every translation, so they stay in view, to
  // clear them
  if (status === 'error') {
    return siteLocales
      .filter((locale) => choices[locale])
      .map((locale) => ({
        locale,
        options: [],
        error: "Couldn't load the style rules to check this one.",
      }));
  }
  if (status !== 'success') return [];
  return siteLocales.flatMap((locale) => {
    const { code, variants } = resolveDeepLTarget(
      locale,
      localeChoices,
      targets,
    );
    const related = styles.filter(
      ({ language }) => rootOf(language) === rootOf(code),
    );
    const choice = choices[locale];
    const options = related.filter(({ language }) =>
      isStyleForTarget(language, code),
    );
    // Only the variants that the locale can switch to
    const others = related.filter(
      (style) => !options.includes(style) && variants.includes(style.language),
    );
    if (options.length === 0 && others.length === 0 && !choice) return [];

    const error = choice
      ? pickError(
          styles.find(({ style_id }) => style_id === choice),
          code,
        )
      : undefined;
    const hint = others.length > 0 ? otherVariantHint(others) : undefined;
    return [{ locale, options, hint, error }];
  });
}

interface StyleFieldsProps {
  rows: StyleRow[];
  state: DeepLStylesState;
  choices: DeepLStyleChoices;
  onChange: (choices: DeepLStyleChoices) => void;
  retry: () => void;
}

/** The content of the section: a select per locale, or why there is none. */
function StyleFields({
  rows,
  state: { status, styles },
  choices,
  onChange,
  retry,
}: StyleFieldsProps) {
  const retryButton = <Button label="Try again" onClick={retry} />;
  if (rows.length === 0) {
    const title = {
      idle: 'Enter the API key to load the style rules',
      loading: 'Loading the style rules',
      error: "Couldn't load the style rules",
      success:
        styles.length > 0
          ? 'No style rules for the languages of this project'
          : 'No style rules in this DeepL account',
    }[status];
    if (status === 'loading') {
      return <BlankSlate placement="section" small loading title={title} />;
    }
    return status === 'error' ? (
      <BlankSlate
        placement="section"
        small
        error
        title={title}
        actions={retryButton}
      />
    ) : (
      <BlankSlate placement="section" small title={title} />
    );
  }

  const pick = (locale: string, styleId: string | null) => {
    const { [locale]: _previous, ...others } = choices;
    onChange(styleId ? { ...others, [locale]: styleId } : others);
  };

  const fields = rows.map(({ locale, options, hint, error }) => (
    <FieldWrapper
      key={locale}
      label={`Style rules for ${formatLocaleLabel(locale)}`}
      hint={hint}
      error={error}
    >
      <SelectInput
        name={`deeplStyle-${locale}`}
        value={choices[locale] ?? null}
        onChange={(next) => pick(locale, next)}
        options={options.map(styleOption)}
        formatOptionLabel={formatApiKeyOptionLabel}
        acceptValueNotIncludedInOptions={(value) => {
          const style = styles.find(({ style_id }) => style_id === value);
          return style ? styleOption(style) : { value, label: value };
        }}
        noOptionsMessage={({ inputValue }: { inputValue: string }) =>
          inputValue
            ? 'No style rules found'
            : 'No style rules for this variant'
        }
        clearable
        placeholder="None"
      />
    </FieldWrapper>
  ));
  return (
    <>
      {fields}
      {status === 'error' && retryButton}
    </>
  );
}

interface DeepLStylesProps {
  apiKey: string;
  useFree: boolean;
  siteLocales: readonly string[];
  /** The style picked for each locale. */
  choices: DeepLStyleChoices;
  onChange: (choices: DeepLStyleChoices) => void;
  /** The DeepL language picked for each locale. */
  localeChoices: DeepLLocaleChoices;
  targets: readonly string[];
}

export default function DeepLStyles({
  apiKey,
  useFree,
  siteLocales,
  choices,
  onChange,
  localeChoices,
  targets,
}: DeepLStylesProps) {
  const [isShown, setIsShown] = useState(false);
  const { retry, ...state } = useDeepLStyles(apiKey, useFree);
  const rows = styleRows(siteLocales, choices, localeChoices, targets, state);

  // A pick that is no longer valid keeps the section open, so its error
  // shows. Once fixed, it stays open where the user is working.
  const hasErrors = rows.some(({ error }) => error);
  useEffect(() => {
    if (hasErrors) setIsShown(true);
  }, [hasErrors]);
  const isOpen = isShown || hasErrors;

  return (
    <Page.Section>
      <Page.SectionTitle
        collapse={{
          open: isOpen,
          onToggle: hasErrors ? undefined : () => setIsShown((shown) => !shown),
        }}
      >
        Style rules
      </Page.SectionTitle>
      {isOpen && (
        <StyleFields
          rows={rows}
          state={state}
          choices={choices}
          onChange={onChange}
          retry={retry}
        />
      )}
    </Page.Section>
  );
}
