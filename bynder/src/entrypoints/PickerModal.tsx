import { CompactView, Login } from '@bynder/compact-view';
import type { RenderModalCtx } from 'datocms-plugin-sdk';
import BlankSlate from 'datocms-react-ui/BlankSlate';
import Button from 'datocms-react-ui/Button';
import Canvas from 'datocms-react-ui/Canvas';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleExclamationIcon } from '../icons';
import { assetFromMedia, nounsFor, parseDocument } from '../lib/assets';
import { BynderClient, BynderClientError } from '../lib/bynderClient';
import {
  compactViewAssetTypes,
  compactViewLanguage,
  pickedAssetIds,
  selectionAssets,
} from '../lib/compactView';
import {
  isConnectionComplete,
  isRecord,
  normalizeFieldParameters,
  resolveConnection,
} from '../lib/parameters';
import { readPickerHeight } from '../lib/pickerHeight';
import type {
  BynderAsset,
  PickerModalParameters,
  PickerModalResult,
} from '../types';
import { useDeepStableValue } from '../utils/useDeepStableValue';
import styles from './PickerModal.module.css';

type Props = {
  ctx: RenderModalCtx;
};

/**
 * What the plugin needs of each picked asset: its IDs. Everything it stores
 * is read from the REST API afterwards, the same way the field later checks
 * the asset.
 */
const PICKED_FIELDS = `
  id
  databaseId
`;

function readModalParameters(value: unknown): PickerModalParameters | null {
  if (!isRecord(value) || !Array.isArray(value.assets)) return null;
  const parsed = parseDocument({ version: 1, assets: value.assets });
  if (!parsed.ok) return null;

  return {
    fieldParameters: normalizeFieldParameters(value.fieldParameters),
    assets: parsed.assets,
    height: readPickerHeight(value.height),
  };
}

function friendlyError(error: unknown): string {
  if (error instanceof BynderClientError) {
    if (error.status === 401 || error.status === 403) {
      return "Bynder didn't accept the API token.";
    }
    return error.message;
  }
  return "Bynder didn't answer.";
}

function verticalBodyPadding(bodyPadding: readonly number[] | undefined) {
  if (!bodyPadding || bodyPadding.length === 0) return 0;
  if (bodyPadding.length === 1) return bodyPadding[0] * 2;
  if (bodyPadding.length === 2) return bodyPadding[0] * 2;
  return bodyPadding[0] + bodyPadding[2];
}

/** The picker can't open: the frame sizes itself to the message */
function SetupProblem({
  ctx,
  title,
  description,
}: {
  ctx: RenderModalCtx;
  title: string;
  description: string;
}) {
  return (
    <Canvas ctx={ctx}>
      <BlankSlate
        placement="inline"
        error
        icon={<CircleExclamationIcon />}
        title={title}
        description={description}
      />
    </Canvas>
  );
}

/**
 * The picker: Bynder's own Compact View, signed in with the token of the
 * plugin settings, so no editor signs in to Bynder.
 */
export default function PickerModal({ ctx }: Props) {
  const stableModalParameters = useDeepStableValue(ctx.parameters);
  const stablePluginParameters = useDeepStableValue(
    ctx.plugin.attributes.parameters,
  );
  const modalParameters = useMemo(
    () => readModalParameters(stableModalParameters),
    [stableModalParameters],
  );
  const fieldParameters = modalParameters?.fieldParameters;
  const connection = useMemo(
    () => resolveConnection(stablePluginParameters),
    [stablePluginParameters],
  );
  const connected = isConnectionComplete(connection);
  const client = useMemo(() => new BynderClient(connection), [connection]);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  // Compact View shows an empty library when Bynder refuses the token, so
  // the plugin asks Bynder itself and says what is wrong
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const { token, portalUrl } = connection;
  // Compact View signs in again whenever this function changes
  const getAccessToken = useCallback(() => token, [token]);
  const authentication = useMemo(
    () => ({ getAccessToken, hideLogout: true }),
    [getAccessToken],
  );
  const portal = useMemo(
    () => ({ url: portalUrl, editable: false }),
    [portalUrl],
  );
  const assetTypes = useMemo(
    () => compactViewAssetTypes(fieldParameters?.assetTypes ?? []),
    [fieldParameters],
  );
  const selectedAssets = useMemo(
    () => (modalParameters?.assets ?? []).map((asset) => asset.id),
    [modalParameters],
  );

  const height = modalParameters?.height;
  useEffect(() => {
    if (height !== undefined && connected) {
      ctx.setHeight(height);
    }
  }, [connected, ctx, height]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry asks Bynder again.
  useEffect(() => {
    if (!connected) return;

    const controller = new AbortController();
    setConnectionError(null);
    client.checkConnection(controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) setConnectionError(friendlyError(error));
    });
    return () => controller.abort();
  }, [client, connected, retryCount]);

  if (!modalParameters || !fieldParameters) {
    return (
      <SetupProblem
        ctx={ctx}
        title="Couldn't open the picker"
        description="Close it and open the Bynder field again."
      />
    );
  }

  const schemaEditor = ctx.currentRole.meta.final_permissions.can_edit_schema;

  if (!connected) {
    return (
      <SetupProblem
        ctx={ctx}
        title="Bynder isn't connected"
        description={
          schemaEditor
            ? 'Add the portal address and the API token in the plugin settings, then open the picker again.'
            : 'Ask an administrator to connect Bynder.'
        }
      />
    );
  }

  const multiple = fieldParameters.cardinality === 'multiple';
  const nouns = nounsFor(fieldParameters.assetTypes);
  const language = compactViewLanguage(ctx.ui.locale);

  /**
   * The selection, in Compact View's order. An asset that was already in the
   * field keeps its stored copy; a new one is read from Bynder, whole.
   */
  const apply = async (picked: readonly unknown[]) => {
    if (applyingRef.current) return;
    const ids = pickedAssetIds(picked).slice(0, multiple ? undefined : 1);
    const storedIds = new Set(
      modalParameters.assets.map((asset) => asset.id.toUpperCase()),
    );
    const newIds = ids.filter((id) => !storedIds.has(id));

    applyingRef.current = true;
    setApplying(true);
    try {
      const details = await client.getAssets(newIds);
      const fresh = new Map<string, BynderAsset>();
      newIds.forEach((id, index) => {
        const media = details[index];
        if (media) fresh.set(id, assetFromMedia(media));
      });

      const result: PickerModalResult = {
        assets: selectionAssets(ids, modalParameters.assets, fresh),
      };
      await ctx.resolve(result);
    } catch (error) {
      applyingRef.current = false;
      setApplying(false);
      void ctx.alert(
        `Couldn't read the selected ${nouns.other} from Bynder. ${friendlyError(error)}`,
      );
    }
  };

  return (
    <Canvas ctx={ctx} noAutoResizer>
      <div
        className={styles.root}
        style={{
          height: `calc(100vh - ${verticalBodyPadding(ctx.bodyPadding)}px)`,
        }}
      >
        {connectionError === null ? (
          <div className={styles.picker} inert={applying ? true : undefined}>
            <Login
              portal={portal}
              authentication={authentication}
              language={language}
            >
              <CompactView
                isContainerMode
                resetStoreOnMount
                language={language}
                mode={multiple ? 'MultiSelect' : 'SingleSelect'}
                assetTypes={assetTypes}
                assetFieldSelection={PICKED_FIELDS}
                selectedAssets={selectedAssets}
                onSuccess={(assets) => void apply(assets)}
              />
            </Login>
          </div>
        ) : (
          <BlankSlate
            placement="area"
            error
            icon={<CircleExclamationIcon />}
            title="Couldn't open Bynder"
            code={connectionError}
            description={
              schemaEditor
                ? 'Check the connection in the plugin settings, then try again.'
                : 'Try again, or ask an administrator to check the Bynder connection.'
            }
            actions={
              <Button
                label="Try again"
                onClick={() => setRetryCount((count) => count + 1)}
              />
            }
          />
        )}
        {applying && (
          <div className={styles.applying}>
            <BlankSlate
              placement="area"
              loading
              title={`Adding the ${nouns.other}`}
            />
          </div>
        )}
      </div>
    </Canvas>
  );
}
