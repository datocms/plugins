import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import Canvas from 'datocms-react-ui/Canvas';
import CardList from 'datocms-react-ui/CardList';
import { Dropdown } from 'datocms-react-ui/Dropdown';
import IconTrigger from 'datocms-react-ui/Dropdown/triggers/IconTrigger';
import {
  DragHandle,
  SortableItem,
  type SortableItemApi,
  SortableList,
} from 'datocms-react-ui/dnd';
import EmptySlot from 'datocms-react-ui/EmptySlot';
import EntityRow from 'datocms-react-ui/EntityRow';
import FieldHint from 'datocms-react-ui/FieldHint';
import Link from 'datocms-react-ui/Link';
import Pill from 'datocms-react-ui/Pill';
import { formatBytes } from 'datocms-react-ui/utils/format';
import get from 'lodash-es/get';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Thumbnail from '../components/Thumbnail';
import { PICKER_MODAL_ID } from '../constants';
import {
  ArrowDownIcon,
  ArrowRightArrowLeftIcon,
  ArrowUpIcon,
  EllipsisVerticalIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from '../icons';
import {
  type AssetCheck,
  assetFacts,
  type CountNouns,
  checkAssets,
  countLabel,
  type DocumentErrorCode,
  moveAsset,
  nounsFor,
  type ParsedDocument,
  parseDocument,
  portalAssetUrl,
  previewUrl,
  serializeDocument,
} from '../lib/assets';
import {
  BynderClient,
  BynderClientError,
  sameAssetId,
} from '../lib/bynderClient';
import {
  isConnectionComplete,
  isRecord,
  normalizeFieldParameters,
  resolveConnection,
  validFieldParameters,
} from '../lib/parameters';
import { pickerHeightFor } from '../lib/pickerHeight';
import type {
  BynderAsset,
  BynderFieldParametersV1,
  PickerModalResult,
} from '../types';
import { pluginSettingsPath } from '../utils/paths';
import { useDeepStableValue } from '../utils/useDeepStableValue';
import styles from './FieldExtension.module.css';

type Props = {
  ctx: RenderFieldExtensionCtx;
};

/** Why the assets couldn't be compared with Bynder */
type CheckProblem = 'token' | 'network' | 'other';

type CheckState = {
  /** What Bynder says about each asset, by its ID in upper case */
  byId: Map<string, AssetCheck>;
  problem: CheckProblem | null;
  loading: boolean;
};

const NO_CHECKS: CheckState = {
  byId: new Map(),
  problem: null,
  loading: false,
};

function checkProblem(error: unknown): CheckProblem {
  if (!(error instanceof BynderClientError)) return 'other';
  if (error.status === 401 || error.status === 403) return 'token';
  return error.code === 'network' ? 'network' : 'other';
}

function canEditSchema(ctx: RenderFieldExtensionCtx): boolean {
  return ctx.currentRole.meta.final_permissions.can_edit_schema;
}

function readPickerResult(value: unknown): PickerModalResult | null {
  if (!isRecord(value) || !Array.isArray(value.assets)) return null;
  const parsed = parseDocument({ version: 1, assets: value.assets });
  return parsed.ok ? { assets: parsed.assets } : null;
}

/** The details line of a row: the type, the format, the size */
function assetDetails(asset: BynderAsset): string {
  const facts = assetFacts(asset);
  if (asset.fileSize !== null) facts.push(formatBytes(asset.fileSize));
  return facts.join(' · ');
}

/** The open row menu that the frame keeps room for (one is open at a time) */
let roomHolder: HTMLElement | null = null;

/**
 * The field's frame is only as tall as its rows, and the kit fits an open
 * menu inside the frame, so in a short field a row's menu would scroll in a
 * sliver. While a menu is open, the frame keeps room for all of it under its
 * trigger (4px away, plus the 30px the kit keeps from the edge): the
 * auto-resizer grows the frame, and shrinks it back once the menu closes.
 * The kit fills the menu's portal right after setting its ref.
 */
function useMenuRoom(anchor: RefObject<HTMLElement | null>) {
  const openMenu = useRef<HTMLElement | null>(null);

  return useCallback(
    (menu: HTMLDivElement | null) => {
      const root = document.documentElement;
      if (openMenu.current && roomHolder === openMenu.current) {
        roomHolder = null;
        root.style.minHeight = '';
      }
      openMenu.current = menu;
      if (!menu) return;

      queueMicrotask(() => {
        if (!anchor.current || !menu.isConnected) return;
        const panel = menu.querySelector('[role="menu"]') ?? menu;
        const bottom = anchor.current.getBoundingClientRect().bottom;
        roomHolder = menu;
        root.style.minHeight = `${Math.ceil(
          bottom + window.scrollY + 4 + panel.scrollHeight + 30,
        )}px`;
      });
    },
    [anchor],
  );
}

type RowMenuProps = {
  title: string;
  /** The page of the asset in the portal */
  portalUrl: string;
  /** Bynder has a newer copy of the asset */
  changed: boolean;
  /** A multiple field with several items: Move up and Move down */
  reorderable: boolean;
  index: number;
  count: number;
  onReplace: () => void;
  onUpdate: () => void;
  onRemove: () => void;
  onMove: (to: number) => void;
};

/** The "⋮" of a row. Move up and Move down are the keyboard's reorder. */
function RowMenu({
  title,
  portalUrl,
  changed,
  reorderable,
  index,
  count,
  onReplace,
  onUpdate,
  onRemove,
  onMove,
}: RowMenuProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const menuRef = useMenuRoom(anchor);

  return (
    <div ref={anchor}>
      <Dropdown
        triggerComponent={IconTrigger}
        icon={EllipsisVerticalIcon}
        label={`Actions for ${title}`}
      >
        {/* A handful of actions: nothing to search */}
        <Dropdown.Menu
          ref={menuRef}
          placement="bottom-end"
          contextualSearch={false}
        >
          {changed && (
            <Dropdown.Option icon={<RefreshIcon />} onPick={onUpdate}>
              Update from Bynder
            </Dropdown.Option>
          )}
          <Dropdown.Option
            icon={<ArrowRightArrowLeftIcon />}
            onPick={onReplace}
          >
            Replace
          </Dropdown.Option>
          <Dropdown.Option icon={<ExternalLinkIcon />} href={portalUrl} newTab>
            Open in Bynder
          </Dropdown.Option>
          {reorderable && index > 0 && (
            <Dropdown.Option
              icon={<ArrowUpIcon />}
              onPick={() => onMove(index - 1)}
            >
              Move up
            </Dropdown.Option>
          )}
          {reorderable && index < count - 1 && (
            <Dropdown.Option
              icon={<ArrowDownIcon />}
              onPick={() => onMove(index + 1)}
            >
              Move down
            </Dropdown.Option>
          )}
          <Dropdown.Separator />
          <Dropdown.Option icon={<TrashIcon />} alert onPick={onRemove}>
            Remove
          </Dropdown.Option>
        </Dropdown.Menu>
      </Dropdown>
    </div>
  );
}

/** What Bynder says now about an asset, next to its name */
function StatusPills({ check }: { check: AssetCheck | undefined }) {
  if (!check) return null;
  if (check.missing) {
    return (
      <Pill
        tone="danger"
        tooltip="Bynder no longer has this asset. Replace or remove it."
      >
        Deleted in Bynder
      </Pill>
    );
  }

  return (
    <>
      {check.archived && (
        <Pill
          tone="warning"
          tooltip="This asset is archived in Bynder. A website may no longer be able to show it."
        >
          Archived
        </Pill>
      )}
      {check.fresh && (
        <Pill tooltip="Bynder changed this asset after it was picked. Update it to copy the changes.">
          Changed in Bynder
        </Pill>
      )}
      {check.limited && (
        <Pill tooltip="Bynder marks this asset as limited use. Check its usage rights.">
          Limited use
        </Pill>
      )}
      {check.watermarked && <Pill>Watermarked</Pill>}
    </>
  );
}

type AssetItemProps = Omit<RowMenuProps, 'title' | 'changed' | 'portalUrl'> & {
  asset: BynderAsset;
  check: AssetCheck | undefined;
  portalUrl: string;
  sortable: SortableItemApi;
  /** A read-only field has no actions */
  disabled: boolean;
};

/**
 * One saved asset: its picture, name, statuses and details, then the "⋮"
 * with its changes
 */
function AssetItem({
  asset,
  check,
  portalUrl,
  sortable,
  disabled,
  ...menu
}: AssetItemProps) {
  return (
    <CardList.Item
      ref={sortable.ref}
      className={styles.item}
      row={{
        summary: (
          <>
            {menu.reorderable && (
              <DragHandle ref={sortable.handleRef} gutter="normal" />
            )}
            <EntityRow
              layout="row"
              image={<Thumbnail url={previewUrl(asset)} type={asset.type} />}
              title={asset.name}
              afterTitle={<StatusPills check={check} />}
            >
              {assetDetails(asset)}
            </EntityRow>
            {/* The row is positioned: the drop line goes on its edges */}
            {sortable.dropIndicator}
          </>
        ),
        actions: !disabled && (
          <RowMenu
            title={asset.name}
            portalUrl={portalAssetUrl(portalUrl, asset.id)}
            changed={Boolean(check && !check.missing && check.fresh)}
            {...menu}
          />
        ),
      }}
    />
  );
}

type AssetListProps = {
  assets: BynderAsset[];
  checks: Map<string, AssetCheck>;
  portalUrl: string;
  nouns: CountNouns;
  multiple: boolean;
  /** A multiple field with several items: drag and drop, Move up, Move down */
  reorderable: boolean;
  disabled: boolean;
  /** The comparison with Bynder runs */
  busy: boolean;
  onAdd: () => void;
  onReplace: (index: number) => void;
  onUpdate: (index: number) => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
};

/**
 * The assets in one card, or the empty slot that fills the field. A multiple
 * field adds more from the card's footer.
 */
function AssetList({
  assets,
  checks,
  portalUrl,
  nouns,
  multiple,
  reorderable,
  disabled,
  busy,
  onAdd,
  onReplace,
  onUpdate,
  onRemove,
  onReorder,
}: AssetListProps) {
  const add = {
    label: multiple ? `Add ${nouns.other}` : `Choose ${nouns.one}`,
    icon: PlusIcon,
    onClick: onAdd,
  };

  return (
    <div aria-busy={busy}>
      {/* Always rendered, so the rows don't remount when reordering starts
          to apply: the list is only disabled */}
      <SortableList
        disabled={!reorderable}
        onDrop={({ source, destination }) =>
          onReorder(source.index, destination.index)
        }
      >
        <CardList
          add={multiple && !disabled ? add : undefined}
          empty={
            <EmptySlot
              message={`No ${multiple ? nouns.other : nouns.one} yet`}
              action={disabled ? undefined : add}
            />
          }
        >
          {assets.map((asset, index) => (
            <SortableItem key={asset.id} id={asset.id} index={index} handle>
              {(sortable) => (
                <AssetItem
                  asset={asset}
                  check={checks.get(asset.id.toUpperCase())}
                  portalUrl={portalUrl}
                  sortable={sortable}
                  disabled={disabled}
                  reorderable={reorderable}
                  index={index}
                  count={assets.length}
                  onReplace={() => onReplace(index)}
                  onUpdate={() => onUpdate(index)}
                  onRemove={() => onRemove(index)}
                  onMove={(to) => onReorder(index, to)}
                />
              )}
            </SortableItem>
          ))}
        </CardList>
      </SortableList>
    </div>
  );
}

/**
 * What's wrong with a saved value that the editor can't read, and the next
 * step: clearing it, or for a newer version's value, updating the plugin
 */
function invalidValueText(
  code: DocumentErrorCode,
  { schemaEditor, canClear }: { schemaEditor: boolean; canClear: boolean },
): string {
  if (code === 'unsupported-version') {
    return `A newer version of the Bynder plugin saved it. ${
      schemaEditor
        ? 'Update the plugin to show it.'
        : 'Ask an administrator to update the plugin.'
    }`;
  }
  return `The saved content isn't a list of Bynder assets.${
    canClear ? ' Clear the field to choose again.' : ''
  }`;
}

/** The link to the plugin's settings, for the roles that can change them */
function SettingsLink({ ctx }: Props) {
  return (
    <Link
      to={pluginSettingsPath({
        pluginId: ctx.plugin.id,
        environment: ctx.environment,
        isEnvironmentPrimary: ctx.isEnvironmentPrimary,
      })}
    >
      plugin settings
    </Link>
  );
}

/** The connection is missing: the next step is the plugin settings */
function NotConnected({ ctx }: Props) {
  return (
    <Callout tone="warning" title="Bynder isn't connected">
      {canEditSchema(ctx) ? (
        <>
          Add the portal address and the API token in the{' '}
          <SettingsLink ctx={ctx} />.
        </>
      ) : (
        'Ask an administrator to connect Bynder.'
      )}
    </Callout>
  );
}

/** The saved assets stay, without what Bynder says about them now */
function CheckError({ ctx, problem }: Props & { problem: CheckProblem }) {
  let text: ReactNode;
  if (problem === 'network') {
    text = "Bynder can't be reached right now. Reload the page to try again.";
  } else if (!canEditSchema(ctx)) {
    text =
      problem === 'token'
        ? "Bynder didn't accept the API token. Ask an administrator to check the connection."
        : 'Ask an administrator to check the Bynder connection.';
  } else {
    text =
      problem === 'token' ? (
        <>
          Bynder didn't accept the token in the <SettingsLink ctx={ctx} />.
        </>
      ) : (
        <>
          Check the connection in the <SettingsLink ctx={ctx} />.
        </>
      );
  }

  return (
    <Callout tone="warning" title="Couldn't compare these assets with Bynder">
      {text}
    </Callout>
  );
}

type FieldProblemOptions = Props & {
  fieldParametersValid: boolean;
  parsed: ParsedDocument;
  /** No connection, and no saved asset to show without one */
  showNotConnected: boolean;
  onClear: () => void;
};

/** What the field shows in place of its assets when it can't show them */
function fieldProblem({
  ctx,
  fieldParametersValid,
  parsed,
  showNotConnected,
  onClear,
}: FieldProblemOptions): ReactNode {
  if (ctx.field.attributes.field_type !== 'json') {
    return (
      <Callout tone="warning">
        The Bynder editor works on JSON fields only.
      </Callout>
    );
  }

  if (!fieldParametersValid) {
    return (
      <Callout tone="warning" title="Unsupported field settings">
        {canEditSchema(ctx)
          ? 'Open the field settings, choose what editors pick and how many, then save the field.'
          : 'Ask an administrator to finish setting up this field.'}
      </Callout>
    );
  }

  if (!parsed.ok) {
    return (
      <>
        <Callout tone="danger" title="Can't show what's saved in this field">
          {invalidValueText(parsed.code, {
            schemaEditor: canEditSchema(ctx),
            canClear: !ctx.disabled,
          })}
        </Callout>
        {!ctx.disabled && parsed.code !== 'unsupported-version' && (
          <Button label="Clear field" onClick={onClear} />
        )}
      </>
    );
  }

  return showNotConnected ? <NotConnected ctx={ctx} /> : null;
}

export default function FieldExtension({ ctx }: Props) {
  const rawValue = get(ctx.formValues, ctx.fieldPath) as unknown;
  const stableRawValue = useDeepStableValue(rawValue);
  const stableFieldParameters = useDeepStableValue(ctx.parameters);
  const stablePluginParameters = useDeepStableValue(
    ctx.plugin.attributes.parameters,
  );
  const fieldParametersValid = validFieldParameters(stableFieldParameters);
  const fieldParameters = useMemo(
    () => normalizeFieldParameters(stableFieldParameters),
    [stableFieldParameters],
  );
  const parsed = useMemo(() => parseDocument(stableRawValue), [stableRawValue]);
  const connection = useMemo(
    () => resolveConnection(stablePluginParameters),
    [stablePluginParameters],
  );
  const connected = isConnectionComplete(connection);
  const client = useMemo(() => new BynderClient(connection), [connection]);
  const [checks, setChecks] = useState<CheckState>(NO_CHECKS);
  // A new order or a removal shows at once, until the form has it
  const [pendingAssets, setPendingAssets] = useState<BynderAsset[] | null>(
    null,
  );

  const savedAssets = useMemo(() => (parsed.ok ? parsed.assets : []), [parsed]);
  const assets = pendingAssets ?? savedAssets;
  const assetsRef = useRef(savedAssets);
  assetsRef.current = savedAssets;

  // biome-ignore lint/correctness/useExhaustiveDependencies: the form's value arrived, so what was pending is in it (or was replaced).
  useEffect(() => {
    setPendingAssets(null);
  }, [savedAssets]);

  // Which copies the field holds, whatever their order: a reorder doesn't
  // ask Bynder again
  const checkKey = useMemo(
    () =>
      savedAssets
        .map((asset) => `${asset.id.toUpperCase()}@${asset.dateModified}`)
        .sort()
        .join(','),
    [savedAssets],
  );

  useEffect(() => {
    if (!fieldParametersValid || !connected || checkKey === '') {
      setChecks(NO_CHECKS);
      return;
    }

    const controller = new AbortController();
    setChecks((current) => ({ ...current, loading: true }));
    void checkAssets(client, assetsRef.current, controller.signal)
      .then((byId) => {
        if (controller.signal.aborted) return;
        setChecks({ byId, problem: null, loading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setChecks({
          byId: new Map(),
          problem: checkProblem(error),
          loading: false,
        });
      });

    return () => controller.abort();
  }, [checkKey, client, connected, fieldParametersValid]);

  const multiple = fieldParameters.cardinality === 'multiple';
  const nouns = nounsFor(fieldParameters.assetTypes);
  const sortingEnabled =
    multiple && assets.length > 1 && !ctx.disabled && connected;

  const persist = async (nextAssets: readonly BynderAsset[]) => {
    await ctx.setFieldValue(ctx.fieldPath, serializeDocument(nextAssets));
  };

  // The new list shows at once, then saves
  const persistNow = (nextAssets: BynderAsset[], failure: string) => {
    setPendingAssets(nextAssets);
    void persist(nextAssets).catch(() => {
      setPendingAssets((current) => (current === nextAssets ? null : current));
      void ctx.alert(failure);
    });
  };

  const openPicker = async (
    currentAssets: BynderAsset[],
    parameters: BynderFieldParametersV1 = fieldParameters,
  ): Promise<BynderAsset[] | null> => {
    if (ctx.disabled) return null;

    const pickerNouns = nounsFor(parameters.assetTypes);
    const height = pickerHeightFor(window.outerHeight);
    const rawResult = await ctx.openModal({
      id: PICKER_MODAL_ID,
      title:
        parameters.cardinality === 'multiple'
          ? `Select ${pickerNouns.other} from Bynder`
          : `Select one ${pickerNouns.one} from Bynder`,
      width: 'xl',
      initialHeight: height,
      parameters: {
        fieldParameters: parameters,
        assets: currentAssets,
        height,
      },
    });
    return readPickerResult(rawResult)?.assets ?? null;
  };

  const openAndPersist = async () => {
    const result = await openPicker(assets);
    if (result) await persist(result);
  };

  const replaceAt = async (index: number) => {
    const current = assets[index];
    if (!current) return;
    const result = await openPicker([current], {
      ...fieldParameters,
      cardinality: 'single',
    });
    const replacement = result?.[0];
    if (!replacement) return;
    const alreadyThere = assets.some(
      (asset, assetIndex) =>
        assetIndex !== index && sameAssetId(asset.id, replacement.id),
    );
    if (alreadyThere) {
      void ctx.alert(`That ${nouns.one} is already in this field.`);
      return;
    }
    const next = [...assets];
    next[index] = replacement;
    await persist(next);
  };

  /** The newer copies that Bynder has, for one asset or for all of them */
  const update = (only?: BynderAsset) => {
    const updated = new Set<string>();
    const next = assets.map((asset) => {
      if (only && asset !== only) return asset;
      const check = checks.byId.get(asset.id.toUpperCase());
      if (!check || check.missing || !check.fresh) return asset;
      updated.add(asset.id.toUpperCase());
      return check.fresh;
    });
    if (updated.size === 0) return;

    // The updated assets are no longer "changed", before Bynder is asked again
    setChecks((current) => {
      const byId = new Map(current.byId);
      for (const id of updated) {
        const check = byId.get(id);
        if (check && !check.missing) byId.set(id, { ...check, fresh: null });
      }
      return { ...current, byId };
    });
    persistNow(next, "Couldn't update the assets. Try again.");
  };

  const clearInvalidValue = async () => {
    if (ctx.disabled) return;
    const confirmed = await ctx.openConfirm({
      title: 'Clear this field?',
      content: "What's saved in it is removed when you save the record.",
      choices: [{ label: 'Clear field', value: 'clear', intent: 'negative' }],
      cancel: { label: 'Cancel', value: 'cancel' },
    });
    if (confirmed === 'clear') {
      await ctx.setFieldValue(ctx.fieldPath, null);
    }
  };

  const problem = fieldProblem({
    ctx,
    fieldParametersValid,
    parsed,
    // Without a connection the saved assets still show, from their stored
    // copies, with nothing to change
    showNotConnected: !connected && assets.length === 0,
    onClear: () => void clearInvalidValue(),
  });
  if (problem) return <Canvas ctx={ctx}>{problem}</Canvas>;

  const readOnly = ctx.disabled || !connected;

  const changedCount = assets.filter((asset) => {
    const check = checks.byId.get(asset.id.toUpperCase());
    return check && !check.missing && check.fresh;
  }).length;

  // A multiple field keeps the drag handles' gutter at the left of its card
  // (and of the message above it) from the first item on, so the card
  // doesn't move when a second item makes the rows reorderable
  const gutter = multiple && !readOnly && assets.length > 0;

  return (
    <Canvas ctx={ctx}>
      <div className={gutter ? styles.gutter : undefined}>
        {!connected && <NotConnected ctx={ctx} />}
        {checks.problem && <CheckError ctx={ctx} problem={checks.problem} />}

        <AssetList
          assets={assets}
          checks={checks.byId}
          portalUrl={connection.portalUrl}
          nouns={nouns}
          multiple={multiple}
          reorderable={sortingEnabled}
          disabled={readOnly}
          busy={checks.loading}
          onAdd={() => void openAndPersist()}
          onReplace={(index) => void replaceAt(index)}
          onUpdate={(index) => update(assets[index])}
          onRemove={(index) =>
            persistNow(
              assets.filter((_asset, assetIndex) => assetIndex !== index),
              "Couldn't remove the asset. Try again.",
            )
          }
          onReorder={(from, to) => {
            if (!sortingEnabled) return;
            persistNow(
              moveAsset(assets, from, to),
              "Couldn't save the new order. Try again.",
            );
          }}
        />

        {changedCount > 0 && !readOnly && (
          <Button
            className={styles.update}
            icon={RefreshIcon}
            label={
              assets.length === 1
                ? 'Update from Bynder'
                : `Update ${countLabel(changedCount)} from Bynder`
            }
            onClick={() => update()}
          />
        )}
      </div>

      {ctx.disabled && <FieldHint hint="This field is read-only." />}
    </Canvas>
  );
}
