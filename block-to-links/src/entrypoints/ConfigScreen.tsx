/**
 * ConfigScreen Component
 *
 * Main configuration screen for the Block-to-Links converter plugin.
 * Provides UI for selecting a block model, analyzing its usage, and
 * converting it to an independent model with links.
 *
 * @module entrypoints/ConfigScreen
 */

import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import ApiKey from 'datocms-react-ui/ApiKey';
import BlankSlate from 'datocms-react-ui/BlankSlate';
import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import CardList from 'datocms-react-ui/CardList';
import { LoadMoreChevron } from 'datocms-react-ui/Chevron';
import EmptySlot from 'datocms-react-ui/EmptySlot';
import EntityRow from 'datocms-react-ui/EntityRow';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import InfoList from 'datocms-react-ui/InfoList';
import { Page } from 'datocms-react-ui/Page';
import Pill from 'datocms-react-ui/Pill';
import ProgressBar from 'datocms-react-ui/ProgressBar';
import SelectInput from 'datocms-react-ui/SelectInput';
import Spinner from 'datocms-react-ui/Spinner';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BlockIcon, CircleExclamationIcon, OpenInNewTabIcon } from '../icons';
import type {
  BlockAnalysis,
  BlockFieldType,
  Conversion,
  ConversionProgress,
  ConversionResult,
  ItemType,
  RecordIssue,
} from '../types';
import { createClient } from '../utils/client';
import {
  hiddenBlocksMessage,
  loadConversion,
  RecordIssuesError,
  runConversion,
  startConversion,
  undoConversion,
} from '../utils/conversion';
import { hasFullAccess } from '../utils/permissions';
import { ANALYSIS_STEP, analyzeBlock } from '../utils/records';
import { directFields } from '../utils/usage';
import s from './styles.module.css';

type Props = {
  ctx: RenderConfigScreenCtx;
};

type Option = {
  label: string;
  value: string;
};

const FIELD_TYPES: Record<BlockFieldType, string> = {
  rich_text: 'Modular content',
  structured_text: 'Structured text',
  single_block: 'Single block',
};

/** The issues that show at first, and the ones that show on request. The API
 * gives the titles of these only */
const FIRST_ISSUES = 3;
const MAX_VISIBLE_ISSUES = 30;

/** A button gives its icon the props of an SVG, and the chevron takes none */
const ShowMoreIcon = () => <LoadMoreChevron />;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// =============================================================================
// Sub-components (extracted to reduce cognitive complexity of ConfigScreen)
// =============================================================================

type BlockPickerProps = {
  loadingBlocks: boolean;
  loadError: string | null;
  blockOptions: Option[];
  selectedBlockId: string;
  handleBlockSelect: (blockId: string) => void;
  /** A conversion runs: the block can't change until it ends */
  converting: boolean;
};

function BlockPicker({
  loadingBlocks,
  loadError,
  blockOptions,
  selectedBlockId,
  handleBlockSelect,
  converting,
}: BlockPickerProps) {
  if (loadingBlocks) {
    return (
      <BlankSlate placement="inline" small loading title="Loading the blocks" />
    );
  }

  if (loadError !== null) {
    return (
      <BlankSlate
        placement="inline"
        small
        error
        icon={<CircleExclamationIcon />}
        title="The connection doesn't work"
        code={loadError}
        description="Reload the page to try again. If a conversion was running, you can continue it or undo it."
        actions={
          <Button label="Reload" onClick={() => window.location.reload()} />
        }
      />
    );
  }

  if (blockOptions.length === 0) {
    return (
      <BlankSlate
        placement="inline"
        small
        icon={<BlockIcon />}
        title="No blocks yet"
        description="Create a block in the blocks library, then reload this page to convert it."
        actions={
          <Button label="Reload" onClick={() => window.location.reload()} />
        }
      />
    );
  }

  return (
    <FieldWrapper
      label="Block to convert"
      hint={
        converting
          ? 'You can pick another block when the conversion ends.'
          : 'The conversion makes a model from the block, copies every block into a record of that model, and links the records where the blocks are.'
      }
    >
      <SelectInput
        value={selectedBlockId || null}
        onChange={(id) => handleBlockSelect(id ?? '')}
        options={blockOptions}
        placeholder="Pick a block"
        disabled={converting}
      />
    </FieldWrapper>
  );
}

type IssuesSectionProps = {
  title: string;
  description?: string;
  issues: RecordIssue[];
  modelName: (modelId: string) => string | undefined;
  envPrefix: string;
  /** What to do once the records are fixed */
  action?: ReactNode;
};

/** Records with the reason why they can't be converted, each with its link */
function IssuesSection({
  title,
  description,
  issues,
  modelName,
  envPrefix,
  action,
}: IssuesSectionProps) {
  const [showsMore, setShowsMore] = useState(false);
  if (issues.length === 0) return null;
  const visible = issues.slice(
    0,
    showsMore ? MAX_VISIBLE_ISSUES : FIRST_ISSUES,
  );
  const hiddenCount = issues.length - visible.length;

  return (
    <Page.Section>
      <Page.SectionTitle>{title}</Page.SectionTitle>
      {description && (
        <Page.SectionDescription>{description}</Page.SectionDescription>
      )}
      <CardList actionsVisibility="always">
        {visible.map((issue) => (
          <CardList.Item
            key={issue.recordId}
            row={{
              summary: (
                <EntityRow
                  layout="row"
                  title={issue.title || `Record ${issue.recordId}`}
                >
                  {[modelName(issue.modelId), issue.reason]
                    .filter(Boolean)
                    .join(' · ')}
                </EntityRow>
              ),
              actions: (
                <Button
                  tone="ghost"
                  size="micro"
                  iconOnly
                  icon={OpenInNewTabIcon}
                  label="Open the record"
                  to={`${envPrefix}/editor/item_types/${issue.modelId}/items/${issue.recordId}/edit`}
                  newTab
                />
              ),
            }}
          />
        ))}
      </CardList>
      {(hiddenCount > 0 || action) && (
        <div className={s.listFooter}>
          {hiddenCount > 0 && !showsMore && (
            <Button
              tone="ghost"
              icon={ShowMoreIcon}
              label={`Show ${hiddenCount} more`}
              onClick={() => setShowsMore(true)}
            />
          )}
          {hiddenCount > 0 && showsMore && (
            <p className={s.meta}>And {hiddenCount} more</p>
          )}
          {action && <div className={s.action}>{action}</div>}
        </div>
      )}
    </Page.Section>
  );
}

type AnalyzedSectionsProps = {
  analysis: BlockAnalysis;
  envPrefix: string;
  canReplace: boolean;
  fullyReplaceBlock: boolean;
  setFullyReplaceBlock: (v: boolean) => void;
  publishAfterChanges: boolean;
  setPublishAfterChanges: (v: boolean) => void;
  handleReset: () => void;
  handleRecheck: () => void;
  handleConvert: () => Promise<void>;
};

function AnalyzedSections({
  analysis,
  envPrefix,
  canReplace,
  fullyReplaceBlock,
  setFullyReplaceBlock,
  publishAfterChanges,
  setPublishAfterChanges,
  handleReset,
  handleRecheck,
  handleConvert,
}: AnalyzedSectionsProps) {
  const { usage, recordsCount, hiddenBlocksCount } = analysis;
  const fields = directFields(usage);
  const issues = analysis.issues.filter(
    ({ onlyOnReplace }) => fullyReplaceBlock || !onlyOnReplace,
  );
  const mustFixFirst = fullyReplaceBlock && issues.length > 0;

  const disabledReason = () => {
    if (fields.length === 0) {
      return 'No field uses this block, so there is nothing to convert.';
    }
    if (fullyReplaceBlock && !canReplace) {
      return 'To delete the block from every record, your role needs full access to all of them.';
    }
    if (fullyReplaceBlock && hiddenBlocksCount > 0) {
      return hiddenBlocksMessage(hiddenBlocksCount);
    }
    if (mustFixFirst) {
      return `The block can't be replaced yet: fix the ${issues.length === 1 ? 'record' : `${issues.length} records`} above, then check again.`;
    }
    return undefined;
  };
  const reason = disabledReason();
  // A disabled button keeps the color of its tone: this one has to look gray
  const convertTone = fullyReplaceBlock ? 'alert' : 'primary';

  return (
    <>
      <Page.Section>
        <Page.SectionTitle>Analysis</Page.SectionTitle>
        <InfoList>
          <InfoList.Row title="Block">
            {usage.block.name} <ApiKey>{usage.block.api_key}</ApiKey>
          </InfoList.Row>
          <InfoList.Row title="Affected records">{recordsCount}</InfoList.Row>
          <InfoList.Row title="Fields">{fields.length}</InfoList.Row>
        </InfoList>
      </Page.Section>

      <Page.Section>
        <Page.SectionTitle>Fields using this block</Page.SectionTitle>
        <CardList
          actionsVisibility="always"
          empty={<EmptySlot message="No field uses this block" />}
        >
          {fields.map((field) => {
            const parent = usage.itemTypes.get(field.itemTypeId);
            return (
              <CardList.Item
                key={field.id}
                row={{
                  summary: (
                    <EntityRow
                      layout="row"
                      title={field.label}
                      afterTitle={
                        <>
                          {parent?.modular_block && <Pill>In a block</Pill>}
                          {field.localized && <Pill>Localized</Pill>}
                        </>
                      }
                    >
                      <ApiKey>{`${parent?.api_key}.${field.apiKey}`}</ApiKey> ·{' '}
                      {FIELD_TYPES[field.type]}
                    </EntityRow>
                  ),
                  actions: (
                    <Button
                      tone="ghost"
                      size="micro"
                      iconOnly
                      icon={OpenInNewTabIcon}
                      label={`Open “${field.label}” in the schema`}
                      to={`${envPrefix}/schema/item_types/${field.itemTypeId}#f${field.id}`}
                      newTab
                    />
                  ),
                }}
              />
            );
          })}
        </CardList>
      </Page.Section>

      <Page.Section>
        <Page.SectionTitle>Options</Page.SectionTitle>
        <FieldWrapper hint="Deletes the original block model and its data after the conversion. The new links field takes its place, and the published records are published again with their links.">
          <SwitchInput
            label="Replace the original block"
            value={fullyReplaceBlock}
            onChange={(v) => setFullyReplaceBlock(v === true)}
          />
        </FieldWrapper>
        {!fullyReplaceBlock && (
          <FieldWrapper hint="Publishes again the records that are already published, with their links. Drafts and records with unpublished changes aren't published.">
            <SwitchInput
              label="Publish the records after the conversion"
              value={publishAfterChanges}
              onChange={(v) => setPublishAfterChanges(v === true)}
            />
          </FieldWrapper>
        )}
      </Page.Section>

      <IssuesSection
        title={mustFixFirst ? 'Fix these records first' : 'Records to skip'}
        description={
          mustFixFirst
            ? 'The block can be replaced only when every record that contains it can be converted.'
            : undefined
        }
        issues={issues}
        modelName={(id) => usage.itemTypes.get(id)?.name}
        envPrefix={envPrefix}
        action={
          mustFixFirst && <Button label="Check again" onClick={handleRecheck} />
        }
      />

      <div className={s.buttons}>
        <Button tone="ghost" label="Cancel" onClick={handleReset} />
        <Button
          tone={reason ? 'soft' : convertTone}
          label={fullyReplaceBlock ? 'Replace block' : 'Convert to model'}
          onClick={handleConvert}
          disabled={reason ? { reason } : undefined}
        />
      </div>
    </>
  );
}

type ProgressSectionProps = {
  title: string;
  progress: ConversionProgress;
};

/**
 * The progress of a task: the bar gives the share, and the spinner before the
 * step shows that the task runs while the bar stands still
 */
function ProgressSection({ title, progress }: ProgressSectionProps) {
  const { step, details, percentage } = progress;

  return (
    <Page.Section>
      <Page.SectionTitle>{title}</Page.SectionTitle>
      <div className={s.progress}>
        <ProgressBar value={percentage / 100} ariaLabel={title} />
        <p className={s.line}>
          <span className={s.status}>
            <Spinner inline label={false} />
            {step}
          </span>
          <span className={s.meta}>{Math.floor(percentage)}%</span>
        </p>
        {/* The line keeps its place while there's nothing to say */}
        <p className={s.details}>{details ?? '\u00a0'}</p>
      </div>
    </Page.Section>
  );
}

type UnfinishedSectionProps = {
  conversion: Conversion;
  /** Why it stopped. Empty when the page was closed in the meantime */
  error: string | null;
  issues: RecordIssue[];
  modelName: (modelId: string) => string | undefined;
  envPrefix: string;
  handleUndo: () => Promise<void>;
  handleContinue: () => Promise<void>;
};

const UNFINISHED: Record<
  Conversion['stage'],
  { text: string; action: string }
> = {
  copying: {
    text: 'The original blocks are all in their place. Continue from where the conversion stopped, or undo it.',
    action: 'Continue',
  },
  replacing: {
    text: 'Every block has its record, and the original block is partly deleted. Finish the conversion to complete it.',
    action: 'Finish the conversion',
  },
  undoing: {
    text: 'The original blocks are all in their place. Finish removing what the conversion added.',
    action: 'Finish undoing',
  },
};

/** A conversion that stopped halfway, because of an error or a closed page */
function UnfinishedSection({
  conversion,
  error,
  issues,
  modelName,
  envPrefix,
  handleUndo,
  handleContinue,
}: UnfinishedSectionProps) {
  const { text, action } = UNFINISHED[conversion.stage];

  return (
    <>
      <div className={s.lastSection}>
        <Callout
          tone="warning"
          title={`The conversion of “${conversion.block.name}” isn't finished`}
        >
          {text}
          {error === null &&
            ' If it still runs in another tab, or for someone else, let it end.'}
        </Callout>
      </div>
      {error !== null && (
        <div className={s.lastSection}>
          <Callout tone="danger" title="Why it stopped">
            <span className={s.error}>{error}</span>
          </Callout>
        </div>
      )}
      <IssuesSection
        title="Fix these records, then continue"
        issues={issues}
        modelName={modelName}
        envPrefix={envPrefix}
      />
      <div className={s.buttons}>
        {conversion.stage === 'copying' && (
          <Button tone="ghost" label="Undo" onClick={handleUndo} />
        )}
        <Button tone="primary" label={action} onClick={handleContinue} />
      </div>
    </>
  );
}

// =============================================================================
// Helper functions (outside component to avoid recreating on render)
// =============================================================================

/**
 * Opens a confirmation dialog for the conversion operation.
 */
async function confirmConversion(
  ctx: Props['ctx'],
  fullyReplaceBlock: boolean,
): Promise<boolean> {
  const sandboxHint = ctx.isEnvironmentPrimary
    ? ' This is your primary environment: try the conversion in a sandbox first.'
    : '';
  const result = await ctx.openConfirm({
    title: fullyReplaceBlock
      ? 'Replace the block with a model?'
      : 'Convert the block to a model?',
    content: fullyReplaceBlock
      ? `This makes a record from every block and puts links in place of the blocks. Then it deletes the original block and its data, also from the older versions of the records. You can't undo this. Make sure nobody edits these records until it ends.${sandboxHint}`
      : `This makes a record from every block and adds a links field next to each block field. The original block stays, and you can delete it later.${sandboxHint}`,
    choices: [
      {
        label: fullyReplaceBlock ? 'Replace block' : 'Convert',
        value: 'convert',
        intent: fullyReplaceBlock ? 'negative' : 'positive',
      },
    ],
    cancel: { label: 'Cancel', value: false },
  });
  return result === 'convert';
}

async function confirmUndo(
  ctx: Props['ctx'],
  { model }: Conversion,
): Promise<boolean> {
  const result = await ctx.openConfirm({
    title: 'Undo the conversion?',
    content: `This deletes the model “${model.name}” with its records, and the links to them. The original blocks stay as they are.`,
    choices: [{ label: 'Undo', value: 'undo', intent: 'negative' }],
    cancel: { label: 'Cancel', value: false },
  });
  return result === 'undo';
}

/** Discriminated union for tracking conversion state */
type ConversionState =
  | { status: 'idle' }
  | { status: 'analyzing'; progress: ConversionProgress }
  | { status: 'analyzed'; analysis: BlockAnalysis }
  | { status: 'running'; title: string; progress: ConversionProgress }
  | {
      status: 'unfinished';
      conversion: Conversion;
      error: string | null;
      issues: RecordIssue[];
    }
  | { status: 'success'; result: ConversionResult }
  | { status: 'error'; message: string };

export default function ConfigScreen({ ctx }: Props) {
  const [selectedBlockId, setSelectedBlockId] = useState<string>('');
  const [conversionState, setConversionState] = useState<ConversionState>({
    status: 'idle',
  });
  const [itemTypes, setItemTypes] = useState<ItemType[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastAnalysis = useRef(0);

  // Replacement mode - if true, fully replaces original block; if false, adds link field alongside
  const [fullyReplaceBlock, setFullyReplaceBlock] = useState(false);

  // Publish mode - if true, publishes again the records that are published
  const [publishAfterChanges, setPublishAfterChanges] = useState(false);

  const pluginId = ctx.plugin.id;
  const plugin = useMemo(() => {
    if (!ctx.currentUserAccessToken) return null;
    const client = createClient(
      ctx.currentUserAccessToken,
      ctx.environment,
      ctx.cmaBaseUrl,
    );
    return { client, pluginId };
  }, [ctx.currentUserAccessToken, ctx.environment, ctx.cmaBaseUrl, pluginId]);

  // Load the blocks, and the conversion that stopped halfway if there is one
  const loadProject = useCallback(async () => {
    if (!plugin) return;
    try {
      setLoadingBlocks(true);
      const [allItemTypes, conversion] = await Promise.all([
        plugin.client.itemTypes.list(),
        loadConversion(plugin),
      ]);
      setItemTypes(allItemTypes);
      if (conversion) {
        setConversionState({
          status: 'unfinished',
          conversion,
          error: null,
          issues: [],
        });
      }
    } catch (error) {
      console.error('Failed to load the blocks:', error);
      setLoadError(messageOf(error));
    } finally {
      setLoadingBlocks(false);
    }
  }, [plugin]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  // Handle block selection
  const handleBlockSelect = useCallback(
    async (blockId: string) => {
      lastAnalysis.current += 1;
      const thisAnalysis = lastAnalysis.current;
      setSelectedBlockId(blockId);
      setConversionState({ status: 'idle' });
      if (!blockId || !plugin) return;

      // Picking another block makes this analysis useless: ignore its result
      const update = (state: ConversionState) => {
        if (lastAnalysis.current === thisAnalysis) setConversionState(state);
      };
      const onProgress = (progress: ConversionProgress) =>
        update({ status: 'analyzing', progress });
      onProgress({ step: ANALYSIS_STEP, percentage: 0 });
      try {
        const analysis = await analyzeBlock(plugin.client, blockId, onProgress);
        update({ status: 'analyzed', analysis });
      } catch (error) {
        update({ status: 'error', message: messageOf(error) });
      }
    },
    [plugin],
  );

  // Reset state
  const handleReset = useCallback(() => {
    lastAnalysis.current += 1;
    setSelectedBlockId('');
    setConversionState({ status: 'idle' });
    setFullyReplaceBlock(false);
    setPublishAfterChanges(false);
    loadProject();
  }, [loadProject]);

  /** Runs a conversion or its undo, and shows how to go on if it stops */
  const run = useCallback(
    async (
      title: string,
      task: (
        onProgress: (progress: ConversionProgress) => void,
      ) => Promise<ConversionResult | null>,
    ) => {
      if (!plugin) return;
      const onProgress = (progress: ConversionProgress) =>
        setConversionState({ status: 'running', title, progress });
      onProgress({ step: 'Starting', percentage: 0 });

      try {
        const result = await task(onProgress);
        if (result) {
          setConversionState({ status: 'success', result });
          ctx.notice(
            `The block was converted to the model “${result.modelApiKey}”.`,
          );
        } else {
          handleReset();
          ctx.notice('The conversion was undone.');
        }
      } catch (error) {
        console.error(error);
        const message = messageOf(error);
        try {
          const conversion = await loadConversion(plugin);
          setConversionState(
            conversion
              ? {
                  status: 'unfinished',
                  conversion,
                  error: message,
                  issues:
                    error instanceof RecordIssuesError ? error.issues : [],
                }
              : { status: 'error', message },
          );
        } catch {
          // The connection is lost: what the plugin saved can't be read now
          setLoadError(message);
        }
      }
    },
    [plugin, ctx, handleReset],
  );

  const handleConvert = useCallback(async () => {
    if (!plugin || conversionState.status !== 'analyzed') return;
    const { block } = conversionState.analysis.usage;
    if (!(await confirmConversion(ctx, fullyReplaceBlock))) return;

    await run('Conversion', (onProgress) =>
      startConversion(
        plugin,
        block.id,
        { replace: fullyReplaceBlock, publish: publishAfterChanges },
        onProgress,
      ),
    );
  }, [
    plugin,
    conversionState,
    ctx,
    fullyReplaceBlock,
    publishAfterChanges,
    run,
  ]);

  const undo = useCallback(
    (conversion: Conversion) =>
      run('Undo', async (onProgress) => {
        if (plugin) await undoConversion(plugin, conversion, onProgress);
        return null;
      }),
    [plugin, run],
  );

  const handleUndo = useCallback(async () => {
    if (conversionState.status !== 'unfinished') return;
    const { conversion } = conversionState;
    if (await confirmUndo(ctx, conversion)) await undo(conversion);
  }, [conversionState, ctx, undo]);

  const handleContinue = useCallback(async () => {
    if (!plugin || conversionState.status !== 'unfinished') return;
    const { conversion } = conversionState;
    if (conversion.stage === 'undoing') {
      await undo(conversion);
    } else {
      await run('Conversion', (onProgress) =>
        runConversion(plugin, conversion, onProgress),
      );
    }
  }, [plugin, conversionState, run, undo]);

  const blockOptions: Option[] = useMemo(
    () =>
      itemTypes
        .filter((itemType) => itemType.modular_block)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, name, api_key }) => ({
          label: `${name} (${api_key})`,
          value: id,
        })),
    [itemTypes],
  );
  const modelName = (modelId: string) =>
    itemTypes.find(({ id }) => id === modelId)?.name;

  // Check for access token
  if (!ctx.currentUserAccessToken) {
    return (
      <Callout tone="warning">
        Grant the plugin the “Current user access token” permission in its
        settings, so it can read and change the schema.
      </Callout>
    );
  }

  const envPrefix = ctx.isEnvironmentPrimary
    ? ''
    : `/environments/${ctx.environment}`;

  if (conversionState.status === 'unfinished') {
    return (
      <UnfinishedSection
        {...conversionState}
        modelName={modelName}
        envPrefix={envPrefix}
        handleUndo={handleUndo}
        handleContinue={handleContinue}
      />
    );
  }

  // The host gives the frame its width and its padding, and draws the
  // "Plugin settings" title above it: the block picker starts the frame, with
  // no Page around it
  return (
    <>
      <BlockPicker
        loadingBlocks={loadingBlocks}
        loadError={loadError}
        blockOptions={blockOptions}
        selectedBlockId={selectedBlockId}
        handleBlockSelect={handleBlockSelect}
        converting={conversionState.status === 'running'}
      />

      {conversionState.status === 'analyzing' && (
        <ProgressSection title="Analysis" progress={conversionState.progress} />
      )}

      {conversionState.status === 'analyzed' && (
        <AnalyzedSections
          analysis={conversionState.analysis}
          envPrefix={envPrefix}
          canReplace={hasFullAccess(ctx)}
          fullyReplaceBlock={fullyReplaceBlock}
          setFullyReplaceBlock={setFullyReplaceBlock}
          publishAfterChanges={publishAfterChanges}
          setPublishAfterChanges={setPublishAfterChanges}
          handleReset={handleReset}
          handleRecheck={() => handleBlockSelect(selectedBlockId)}
          handleConvert={handleConvert}
        />
      )}

      {conversionState.status === 'running' && loadError === null && (
        <ProgressSection
          title={conversionState.title}
          progress={conversionState.progress}
        />
      )}

      {conversionState.status === 'success' && (
        <>
          {/* "Convert another block" follows the section */}
          <Page.Section className={s.lastSection}>
            <Page.SectionTitle>Conversion</Page.SectionTitle>
            <InfoList>
              <InfoList.Row title="Status">
                <Pill tone="success">Done</Pill>
              </InfoList.Row>
              <InfoList.Row title="New model">
                <ApiKey>{conversionState.result.modelApiKey}</ApiKey>
              </InfoList.Row>
              <InfoList.Row title="Records created">
                {conversionState.result.recordsCount}
              </InfoList.Row>
              <InfoList.Row title="Fields converted">
                {conversionState.result.fieldsCount}
              </InfoList.Row>
            </InfoList>
          </Page.Section>
          {conversionState.result.warnings.map((warning) => (
            <div key={warning} className={s.lastSection}>
              <Callout tone="warning">{warning}</Callout>
            </div>
          ))}
          <IssuesSection
            title="Records skipped"
            issues={conversionState.result.skipped}
            modelName={modelName}
            envPrefix={envPrefix}
          />
          <Button
            tone="primary"
            label="Convert another block"
            onClick={handleReset}
          />
        </>
      )}

      {conversionState.status === 'error' && (
        <Page.Section className={s.endSection}>
          <Page.SectionTitle>Conversion</Page.SectionTitle>
          <BlankSlate
            placement="inline"
            small
            error
            icon={<CircleExclamationIcon />}
            title="Something went wrong"
            code={conversionState.message}
            description="Nothing was left halfway. Pick the block again to start over."
            actions={<Button label="Try again" onClick={handleReset} />}
          />
        </Page.Section>
      )}
    </>
  );
}
