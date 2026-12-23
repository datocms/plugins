import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import Canvas from 'datocms-react-ui/Canvas';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import PasswordInput from 'datocms-react-ui/PasswordInput';
import RadioGroupInput, {
  type RadioGroupOption,
} from 'datocms-react-ui/RadioGroupInput';
import StringInput from 'datocms-react-ui/StringInput';
import isEqual from 'lodash-es/isEqual';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { BynderClient, BynderClientError } from '../lib/bynderClient';
import {
  type ConnectionErrors,
  isPublishCheck,
  normalizePluginParameters,
  validateConnection,
} from '../lib/parameters';
import type { BynderPluginParametersV1, PublishCheck } from '../types';

type Props = {
  ctx: RenderConfigScreenCtx;
};

const READ_ONLY_REASON = "Your role can't change the plugin settings.";

const PUBLISH_CHECK_OPTIONS: readonly RadioGroupOption<PublishCheck>[] = [
  {
    value: 'confirm',
    label: 'Ask the editor to confirm',
    hint: 'The editor sees which assets are archived or deleted, and chooses to publish or not.',
  },
  {
    value: 'block',
    label: 'Stop the publication',
    hint: "The record can't be published from DatoCMS until the assets are replaced or removed.",
  },
  { value: 'off', label: "Don't check" },
];

/**
 * The error of the field that a failed check points to: the token that
 * Bynder refused, or an address that doesn't answer. Null when it could be
 * either.
 */
function connectionError(error: unknown): ConnectionErrors | null {
  if (!(error instanceof BynderClientError)) return null;
  if (error.status === 401 || error.status === 403) {
    return { token: "Bynder didn't accept this token." };
  }
  if (error.code === 'network') {
    return { portalUrl: "Couldn't reach a Bynder portal at this address." };
  }
  if (error.status === 404 || error.code === 'invalid-response') {
    return { portalUrl: "There's no Bynder portal at this address." };
  }
  return null;
}

export default function ConfigScreen({ ctx }: Props) {
  const incoming = useMemo(
    () => normalizePluginParameters(ctx.plugin.attributes.parameters),
    [ctx.plugin.attributes.parameters],
  );
  const [draft, setDraft] = useState<BynderPluginParametersV1>(incoming);
  const [errors, setErrors] = useState<ConnectionErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const canEdit = ctx.currentRole.meta.final_permissions.can_edit_schema;
  const isDirty = !isEqual(draft, incoming);

  useEffect(() => {
    setDraft(incoming);
    setErrors({});
  }, [incoming]);

  function update(patch: Partial<BynderPluginParametersV1>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  async function saveSettings() {
    const normalized = normalizePluginParameters(draft);
    const validation = validateConnection(normalized);
    setErrors(validation.errors);
    if (!validation.valid || !canEdit) return;

    setIsSaving(true);
    try {
      // A one-asset request proves the address and the token before they're
      // saved
      await new BynderClient(normalized).checkConnection();
      await ctx.updatePluginParameters(normalized);
      ctx.notice(
        'Bynder connected. Add the Bynder editor to a JSON field to use it.',
      );
    } catch (error) {
      const fieldError = connectionError(error);
      if (fieldError) {
        setErrors(fieldError);
      } else {
        // The alert stays open until the user closes it: the saving state
        // ends without waiting for it
        void ctx
          .alert(
            "Couldn't connect to Bynder. Check the address and the token, then save again.",
          )
          .catch(() => undefined);
      }
    } finally {
      setIsSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The same cases that disable the Save button
    if (!canEdit || !isDirty || isSaving) return;
    void saveSettings();
  }

  const inputsDisabled = !canEdit || isSaving;

  // The host gives the frame its width and its padding, and draws the
  // "Plugin settings" title above it: the fields start the frame, with no
  // Page around them
  return (
    <Canvas ctx={ctx}>
      {/* noValidate: the address errors show on their field, not in a bubble
          of the browser */}
      <form noValidate onSubmit={handleSubmit}>
        {!canEdit && <Callout>{READ_ONLY_REASON}</Callout>}
        <FieldWrapper
          label="Bynder portal"
          required
          hint="The address you open Bynder at."
          error={errors.portalUrl}
        >
          <StringInput
            type="url"
            code
            spellCheck={false}
            autoComplete="off"
            placeholder="https://example.bynder.com"
            value={draft.portalUrl}
            disabled={inputsDisabled}
            onChange={(portalUrl) => update({ portalUrl: portalUrl ?? '' })}
          />
        </FieldWrapper>
        <FieldWrapper
          label="API token"
          required
          hint="A permanent token that can read assets, from the portal settings in Bynder. Anyone who can open this project can read it."
          error={errors.token}
        >
          <PasswordInput
            autoComplete="off"
            spellCheck={false}
            value={draft.token}
            disabled={inputsDisabled}
            onChange={(token) => update({ token: token ?? '' })}
          />
        </FieldWrapper>
        <FieldWrapper label="When a record with archived or deleted assets is published">
          <RadioGroupInput
            options={PUBLISH_CHECK_OPTIONS}
            value={draft.publishCheck}
            disabled={inputsDisabled}
            onChange={(publishCheck) => {
              if (isPublishCheck(publishCheck)) update({ publishCheck });
            }}
          />
        </FieldWrapper>
        {canEdit && (
          <Button
            submit
            tone="primary"
            label="Save"
            busy={isSaving}
            disabled={
              isDirty ? undefined : { reason: 'There are no changes to save.' }
            }
          />
        )}
      </form>
    </Canvas>
  );
}
