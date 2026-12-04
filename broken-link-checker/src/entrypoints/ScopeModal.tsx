import type { RenderModalCtx } from 'datocms-plugin-sdk';
import { useRegisterActions } from 'datocms-react-ui/Actions';
import Button from 'datocms-react-ui/Button';
import Canvas from 'datocms-react-ui/Canvas';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import IdText from 'datocms-react-ui/IdText';
import RadioGroupInput from 'datocms-react-ui/RadioGroupInput';
import SelectInput from 'datocms-react-ui/SelectInput';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import { type FormEvent, useState } from 'react';
import { ALL_SCOPE, isScope, type Scope } from '../report/scope';
import { useFrameSizedToContent } from '../ui/useFrameSizedToContent';
import styles from './ScopeModal.module.css';

/** What the project page passes to `openModal`. */
export type ScopeModalParams = {
  environment: string;
  models: { id: string; name: string }[];
  locales: { code: string; label: string }[];
  scope: Scope;
};

/**
 * The `initialHeight` of the dialog: its content height (the host adds the
 * 20px body padding) before it measures itself, so the frame doesn't jump.
 * The locale field shows only on multi-locale sites. Measured in a browser on
 * the dialog as it opens on the whole project ("All models", "All locales")
 * of the primary environment, at the 600px width of `width: 's'`, plus 86px
 * for the "Skip unpublished records" switch and its two-line hint.
 */
export function scopeModalHeight(multiLocale: boolean): number {
  return multiLocale ? 435 : 301;
}

type Option = { label: string; value: string };

type Extent = 'all' | 'some';

const MODEL_EXTENTS = [
  { value: 'all', label: 'All models' },
  { value: 'some', label: 'Only some models' },
] as const;

const LOCALE_EXTENTS = [
  { value: 'all', label: 'All locales' },
  { value: 'some', label: 'Only some locales' },
] as const;

/** Escape, the Cancel of the footer. */
const CANCEL_ACTION_ID = 'brokenLinkChecker.scopeCancel';

/** The input ids, for the focus after a failed submit. */
const MODELS_INPUT_ID = 'scope-models';
const LOCALES_INPUT_ID = 'scope-locales';

function isEntryList<K extends string>(
  value: unknown,
  keys: readonly K[],
): value is Record<K, string>[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        keys.every(
          (key) => typeof (entry as Record<string, unknown>)[key] === 'string',
        ),
    )
  );
}

function isModalParams(value: unknown): value is ScopeModalParams {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.environment === 'string' &&
    isEntryList(candidate.models, ['id', 'name']) &&
    isEntryList(candidate.locales, ['code', 'label']) &&
    isScope(candidate.scope)
  );
}

/** The listed IDs that are still offered; `'all'` starts with nothing picked. */
function knownIds(ids: Scope['modelIds'], options: readonly Option[]) {
  if (ids === 'all') return [];
  const available = new Set(options.map((option) => option.value));
  return ids.filter((id) => available.has(id));
}

const asExtent = (value: string | null): Extent =>
  value === 'some' ? 'some' : 'all';

/**
 * "Choose what to scan". The dialog ends with a footer, so the host draws no
 * cross (`closeDisabled`): Cancel, and Escape, resolve nothing.
 */
export default function ScopeModal({ ctx }: { ctx: RenderModalCtx }) {
  useFrameSizedToContent();
  // The form registers Escape, so it sits inside the Canvas that holds the keys.
  return (
    <Canvas ctx={ctx}>
      <ScopeForm ctx={ctx} />
    </Canvas>
  );
}

/** What the scan reads; `environment` only when it isn't the primary one. */
function Intro({
  environment,
  excludeUnpublished,
}: {
  environment: string | null;
  excludeUnpublished: boolean;
}) {
  const scanned = excludeUnpublished
    ? 'published record'
    : 'record, drafts included';
  return (
    <p className={styles.intro}>
      {environment === null ? (
        `Scans the latest saved version of each ${scanned}.`
      ) : (
        <>
          Scans the latest saved version of each {scanned} in the{' '}
          <IdText id={environment} /> environment.
        </>
      )}
    </p>
  );
}

function ScopeForm({ ctx }: { ctx: RenderModalCtx }) {
  const params: ScopeModalParams = isModalParams(ctx.parameters)
    ? ctx.parameters
    : {
        environment: ctx.environment,
        models: [],
        locales: [],
        scope: ALL_SCOPE,
      };
  const modelOptions = params.models.map(({ id, name }) => ({
    value: id,
    label: name,
  }));
  const localeOptions = params.locales.map(({ code, label }) => ({
    value: code,
    label,
  }));
  const multiLocale = localeOptions.length > 1;
  const [modelExtent, setModelExtent] = useState<Extent>(
    params.scope.modelIds === 'all' ? 'all' : 'some',
  );
  const [modelIds, setModelIds] = useState(() =>
    knownIds(params.scope.modelIds, modelOptions),
  );
  const [localeExtent, setLocaleExtent] = useState<Extent>(
    multiLocale && params.scope.localeIds !== 'all' ? 'some' : 'all',
  );
  const [localeIds, setLocaleIds] = useState(() =>
    knownIds(params.scope.localeIds, localeOptions),
  );
  const [excludeUnpublished, setExcludeUnpublished] = useState(
    params.scope.excludeUnpublished === true,
  );
  // Errors show after a submit attempt, then follow the selection.
  const [attempted, setAttempted] = useState(false);
  const limitModels = modelExtent === 'some';
  const limitLocales = multiLocale && localeExtent === 'some';
  const modelsMissing = limitModels && modelIds.length === 0;
  const localesMissing = limitLocales && localeIds.length === 0;

  const cancel = () => {
    void ctx.resolve(null);
  };

  // A key that only makes sense as a key: it doesn't show in the palette.
  useRegisterActions([
    {
      id: CANCEL_ACTION_ID,
      name: 'Cancel',
      shortcut: { key: 'escape' },
      palette: 'hidden',
      run: cancel,
    },
  ]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (modelsMissing || localesMissing) {
      setAttempted(true);
      document
        .getElementById(modelsMissing ? MODELS_INPUT_ID : LOCALES_INPUT_ID)
        ?.focus();
      return;
    }
    const scope: Scope = {
      modelIds: limitModels ? modelIds : 'all',
      localeIds: limitLocales ? localeIds : 'all',
      excludeUnpublished,
    };
    void ctx.resolve(scope);
  };

  return (
    <form onSubmit={submit} noValidate>
      <Intro
        environment={ctx.isEnvironmentPrimary ? null : params.environment}
        excludeUnpublished={excludeUnpublished}
      />
      <FieldWrapper label="Models">
        <RadioGroupInput
          value={modelExtent}
          onChange={(value) => setModelExtent(asExtent(value))}
          options={MODEL_EXTENTS}
        />
      </FieldWrapper>
      {limitModels && (
        <FieldWrapper
          id={MODELS_INPUT_ID}
          label="Models to scan"
          required
          error={
            attempted && modelsMissing ? 'Pick at least one model.' : undefined
          }
        >
          <SelectInput
            multiple
            value={modelIds}
            onChange={(ids) => setModelIds(ids ?? [])}
            options={modelOptions}
            placeholder="Select models…"
            noOptionsMessage={() => 'No models found'}
            closeMenuOnSelect={false}
          />
        </FieldWrapper>
      )}
      {multiLocale && (
        <FieldWrapper label="Locales">
          <RadioGroupInput
            value={localeExtent}
            onChange={(value) => setLocaleExtent(asExtent(value))}
            options={LOCALE_EXTENTS}
          />
        </FieldWrapper>
      )}
      {limitLocales && (
        <FieldWrapper
          id={LOCALES_INPUT_ID}
          label="Locales to scan"
          hint="Fields that aren't localized are always scanned."
          required
          error={
            attempted && localesMissing
              ? 'Pick at least one locale.'
              : undefined
          }
        >
          <SelectInput
            multiple
            value={localeIds}
            onChange={(ids) => setLocaleIds(ids ?? [])}
            options={localeOptions}
            placeholder="Select locales…"
            noOptionsMessage={() => 'No locales found'}
            closeMenuOnSelect={false}
          />
        </FieldWrapper>
      )}
      <FieldWrapper hint="If enabled, records that were never published, or were unpublished, aren't scanned. Published records with unpublished changes still are.">
        <SwitchInput
          label="Skip unpublished records"
          value={excludeUnpublished}
          onChange={(value) => setExcludeUnpublished(value === true)}
        />
      </FieldWrapper>
      <div className={styles.actions}>
        <Button tone="ghost" label="Cancel" onClick={cancel} />
        <Button tone="primary" submit label="Scan links" />
      </div>
    </form>
  );
}
