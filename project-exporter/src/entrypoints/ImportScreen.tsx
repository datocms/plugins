import { buildClient } from '@datocms/cma-client-browser';
import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import {
  dropTargetClassName,
  useFileDropTarget,
  useFilePicker,
} from 'datocms-react-ui/dnd';
import FeedbackDot from 'datocms-react-ui/FeedbackDot';
import InfoList from 'datocms-react-ui/InfoList';
import { Page } from 'datocms-react-ui/Page';
import ProgressBar from 'datocms-react-ui/ProgressBar';
import SmartDate from 'datocms-react-ui/SmartDate';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DumpError } from '../import/dump/reader';
import type { ReplacedId } from '../import/plan/ids';
import {
  DUPLICATE_PROJECT_DOCS,
  type Finding,
  preflight,
} from '../import/preflight';
import { type Prepared, prepare } from '../import/prepare';
import {
  type ImportResult,
  type Progress,
  runImport,
  type Step,
} from '../import/run';
import { describeError } from '../import/utils/errors';
import s from './styles.module.css';

export type ImportView =
  | { kind: 'idle'; error?: string }
  | { kind: 'reading'; records: number; total: number }
  | { kind: 'ready'; name: string; prepared: Prepared; findings: Finding[] }
  | { kind: 'importing'; progress: Progress; stopping: boolean }
  | { kind: 'done'; result: ImportResult }
  | { kind: 'stopped'; cancelled: boolean; reason: string };

const STEPS: Step[] = ['folders', 'assets', 'records', 'finishing'];

const STEP_LABELS: Record<Step, string> = {
  folders: 'Creating asset folders',
  assets: 'Uploading assets',
  records: 'Creating records',
  finishing: 'Completing records',
};

const STATES = {
  error: { tone: 'danger', word: 'Problem' },
  warning: { tone: 'warning', word: 'Warning' },
  ok: { tone: 'success', word: 'Passed' },
} as const;

const LEVELS: Finding['level'][] = ['error', 'warning', 'ok'];

const PROGRESS_INTERVAL_MS = 100;
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

const numbers = new Intl.NumberFormat('en');

const count = (value: number, one: string, many = `${one}s`) =>
  `${numbers.format(value)} ${value === 1 ? one : many}`;

const contentOf = (records: number, uploads: number, folders: number) =>
  `${count(records, 'record')}, ${count(uploads, 'asset')} and ${count(folders, 'asset folder')}`;

const NAMES_SHOWN = 10;

/** The first file names of a list, and how many more there are. */
function names(files: string[]): string {
  const shown = files.slice(0, NAMES_SHOWN).join(', ');
  return files.length > NAMES_SHOWN
    ? `${shown} and ${numbers.format(files.length - NAMES_SHOWN)} more`
    : shown;
}

/** Old IDs next to the new ones, as a CSV file the browser downloads. */
function downloadReplacedIds(replaced: ReplacedId[]): void {
  const lines = [
    'type,old_id,new_id',
    ...replaced.map(({ kind, oldId, newId }) => `${kind},${oldId},${newId}`),
  ];
  const url = URL.createObjectURL(
    new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' }),
  );
  const element = document.createElement('a');
  element.href = url;
  element.download = 'replaced-ids.csv';
  document.body.appendChild(element);
  element.click();
  element.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

function DuplicateLink() {
  return (
    <a href={DUPLICATE_PROJECT_DOCS} target="_blank" rel="noreferrer">
      Duplicate the source project
    </a>
  );
}

function Checks({ findings }: { findings: Finding[] }) {
  const sorted = [...findings].sort(
    (a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level),
  );
  return (
    <ul className={s.checks}>
      {sorted.map((finding) => (
        <li key={finding.title} className={s.check}>
          <span className={s.state}>
            <FeedbackDot tone={STATES[finding.level].tone} />
            {STATES[finding.level].word}
          </span>
          <div>
            {finding.title}
            {finding.details && (
              <ul className={s.details}>
                {finding.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

type ImportScreenProps = {
  view: ImportView;
  environment: string;
  onChoose: (files: File[]) => void;
  // A returned promise keeps the button busy until it settles.
  onCheckAgain: (name: string, prepared: Prepared) => Promise<void> | void;
  onImport: (prepared: Prepared) => Promise<void> | void;
  onCancel: () => Promise<void> | void;
  onStartOver: () => void;
};

/**
 * What the screen shows for each moment of an import. Before a dump is
 * chosen it is one section of the settings; from then on, the whole screen.
 */
export function ImportScreen({
  view,
  environment,
  onChoose,
  onCheckAgain,
  onImport,
  onCancel,
  onStartOver,
}: ImportScreenProps) {
  const { ref, isOver } = useFileDropTarget({ onDrop: onChoose });
  const { open: pick, input } = useFilePicker({ onPick: onChoose });

  switch (view.kind) {
    case 'idle':
      return (
        <Page.Section>
          <Page.SectionTitle>Import a project dump</Page.SectionTitle>
          <Page.SectionDescription>
            Brings the records and assets of a project dump into the{' '}
            <code>{environment}</code> environment, with the same IDs. The
            environment needs the exact same schema as the dump and no records
            or assets: <DuplicateLink /> with the schema only, and import there.
          </Page.SectionDescription>
          {view.error && <Callout tone="danger">{view.error}</Callout>}
          <div
            ref={ref}
            className={`${s.drop} ${dropTargetClassName({ isOver })}`}
          >
            {input}
            <Button label="Choose a dump" onClick={pick} />
            <span className={s.subtle}>Or drop the zip file here.</span>
          </div>
        </Page.Section>
      );

    case 'reading':
      return (
        <div className={s.readout}>
          <ProgressBar
            value={view.total ? view.records / view.total : undefined}
            ariaLabel="Reading the dump"
          />
          <p className={s.line}>
            <span>Reading the dump</span>
            {view.total > 0 && (
              <span className={s.meta}>
                {numbers.format(view.records)} of {count(view.total, 'record')}
              </span>
            )}
          </p>
        </div>
      );

    case 'ready': {
      const { prepared, findings, name } = view;
      const { manifest } = prepared.dump;
      const blocked = findings.some((finding) => finding.level === 'error');
      return (
        <>
          <Page.Section className={s.section}>
            {findings.some((finding) => finding.duplicate) && (
              <Callout tone="danger" title="This dump cannot be imported here">
                The import needs a project with the exact same schema as the
                dump, and no records or assets. <DuplicateLink /> with the
                schema only, and import there.
              </Callout>
            )}
            <InfoList>
              <InfoList.Row title="File">{name}</InfoList.Row>
              <InfoList.Row title="Exported">
                <SmartDate value={manifest.createdAt} /> from the{' '}
                <code>{manifest.site.environment}</code> environment
              </InfoList.Row>
              <InfoList.Row title="Records">
                {numbers.format(prepared.plan.records.length)}
              </InfoList.Row>
              <InfoList.Row title="Assets">
                {numbers.format(prepared.uploads.length)}
              </InfoList.Row>
              <InfoList.Row title="Asset folders">
                {numbers.format(prepared.folders.length)}
              </InfoList.Row>
            </InfoList>
          </Page.Section>
          <Page.Section className={s.section}>
            <Page.SectionTitle>Checks</Page.SectionTitle>
            <Checks findings={findings} />
          </Page.Section>
          <div className={s.actions}>
            <Button
              tone="primary"
              label="Import"
              disabled={
                blocked ? { reason: 'Solve the problems first' } : false
              }
              onClick={() => onImport(prepared)}
            />
            {blocked && (
              <Button
                label="Check again"
                onClick={() => onCheckAgain(name, prepared)}
              />
            )}
            <Button tone="ghost" label="Cancel" onClick={onStartOver} />
          </div>
        </>
      );
    }

    case 'importing': {
      const { step, done, total } = view.progress;
      const task = view.stopping ? 'Stopping' : STEP_LABELS[step];
      return (
        <>
          <div className={s.readout}>
            <ProgressBar
              value={total ? done / total : undefined}
              ariaLabel={task}
            />
            <p className={s.line}>
              <span>{task}</span>
              <span className={s.meta}>
                {numbers.format(done)} of {numbers.format(total)}
              </span>
            </p>
            <p className={s.meta}>
              Step {STEPS.indexOf(step) + 1} of {STEPS.length}. Keep this page
              open: the import stops when you leave it.
            </p>
          </div>
          <Button
            label="Cancel import"
            disabled={
              view.stopping ? { reason: 'The import is stopping' } : false
            }
            onClick={onCancel}
          />
        </>
      );
    }

    case 'done': {
      const { result } = view;
      const replaced = result.replacedIds.length;
      const streamed = result.streamedVideos;
      const noPoster = result.withoutPoster;
      const videos = streamed.length + noPoster.length > 0;
      return (
        <>
          <Callout tone="success" title="Import complete">
            {contentOf(result.records, result.uploads, result.folders)} are now
            in the <code>{environment}</code> environment.
          </Callout>
          {videos && (
            <Page.Section className={s.section}>
              <Page.SectionTitle>Videos to check</Page.SectionTitle>
              {streamed.length > 0 && (
                <Page.SectionDescription>
                  {count(streamed.length, 'video')} came from the streaming copy,
                  because the source project does not hand out original video
                  files: {names(streamed)}. A streaming copy is another encoding
                  of the same video and can be of lower quality.
                </Page.SectionDescription>
              )}
              {noPoster.length > 0 && (
                <Page.SectionDescription>
                  {count(noPoster.length, 'video')} kept the default poster
                  frame, because DatoCMS was still processing the file when the
                  import ended: {names(noPoster)}. Set the poster frame in the
                  media area.
                </Page.SectionDescription>
              )}
            </Page.Section>
          )}
          {replaced > 0 && (
            <Page.Section className={s.section}>
              <Page.SectionTitle>Replaced IDs</Page.SectionTitle>
              <Page.SectionDescription>
                {count(replaced, 'numeric ID')} could not be kept, so each of
                those records, blocks, assets and asset folders has a new ID.
                Links and references already use the new ones. The list has
                every old ID next to its new one: download it now, because it is
                gone when you leave this screen.
              </Page.SectionDescription>
              <Button
                label="Download the ID list"
                onClick={() => downloadReplacedIds(result.replacedIds)}
              />
            </Page.Section>
          )}
          <Button label="Done" onClick={onStartOver} />
        </>
      );
    }

    case 'stopped':
      return (
        <>
          <Callout
            tone={view.cancelled ? 'warning' : 'danger'}
            title={view.cancelled ? 'Import cancelled' : 'The import stopped'}
          >
            What was imported until then is still in the{' '}
            <code>{environment}</code> environment. To import again, start from
            an empty environment.
          </Callout>
          {!view.cancelled && <p className={s.reason}>{view.reason}</p>}
          <Button label="Back to the plugin settings" onClick={onStartOver} />
        </>
      );
  }
}

/** The import of a dump: its current moment, and what moves it on. */
export function useImport(ctx: RenderConfigScreenCtx): ImportScreenProps {
  const [view, setView] = useState<ImportView>({ kind: 'idle' });
  // The dump in use, the import that runs and the latest choice of a file:
  // what a later choice or leaving the page has to stop.
  const open = useRef<Prepared | null>(null);
  const running = useRef<AbortController | null>(null);
  const choice = useRef(0);

  const token = ctx.currentUserAccessToken;
  const client = useMemo(
    () =>
      token
        ? buildClient({
            apiToken: token,
            environment: ctx.environment,
            baseUrl: ctx.cmaBaseUrl,
          })
        : null,
    [token, ctx.environment, ctx.cmaBaseUrl],
  );

  useEffect(
    () => () => {
      choice.current++;
      running.current?.abort();
      void open.current?.dump.close();
    },
    [],
  );

  const release = () => {
    void open.current?.dump.close();
    open.current = null;
  };

  const check = async (name: string, prepared: Prepared) => {
    if (!client) return;
    const mine = choice.current;
    const findings = await preflight(prepared, client, {
      environment: ctx.environment,
      primary: ctx.isEnvironmentPrimary,
    });
    if (mine === choice.current)
      setView({ kind: 'ready', name, prepared, findings });
  };

  const choose = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    if (!client) {
      await ctx.alert('A user access token is required to import a dump.');
      return;
    }
    release();
    const mine = ++choice.current;
    setView({ kind: 'reading', records: 0, total: 0 });
    try {
      const prepared = await prepare(file, (records, total) => {
        if (mine === choice.current)
          setView({ kind: 'reading', records, total });
      });
      if (mine !== choice.current) {
        void prepared.dump.close();
        return;
      }
      open.current = prepared;
      await check(file.name, prepared);
    } catch (error) {
      if (mine !== choice.current) return;
      release();
      setView({
        kind: 'idle',
        error:
          error instanceof DumpError
            ? error.message
            : `The dump could not be checked: ${describeError(error)}`,
      });
    }
  };

  const startOver = () => {
    choice.current++;
    release();
    setView({ kind: 'idle' });
  };

  const startImport = async (prepared: Prepared) => {
    if (!client) return;
    const { plan, uploads, folders } = prepared;
    const confirmed = await ctx.openConfirm({
      title: `Import into ${ctx.environment}?`,
      content: `${contentOf(plan.records.length, uploads.length, folders.length)} will be created in this environment. This cannot be undone.`,
      choices: [{ label: 'Import', value: true, intent: 'positive' }],
      cancel: { label: 'Cancel', value: false },
    });
    if (!confirmed) return;

    const controller = new AbortController();
    running.current = controller;
    let shown = 0;
    setView({
      kind: 'importing',
      stopping: false,
      progress: { step: 'folders', done: 0, total: folders.length },
    });
    try {
      const result = await runImport(prepared, client, {
        signal: controller.signal,
        onProgress: (progress) => {
          const now = Date.now();
          const edge = progress.done === 0 || progress.done === progress.total;
          if (!edge && now - shown < PROGRESS_INTERVAL_MS) return;
          shown = now;
          setView((current) =>
            current.kind === 'importing' ? { ...current, progress } : current,
          );
        },
      });
      setView({ kind: 'done', result });
      ctx.notice('Import complete');
    } catch (error) {
      setView({
        kind: 'stopped',
        cancelled: controller.signal.aborted,
        reason: describeError(error),
      });
    } finally {
      running.current = null;
      release();
    }
  };

  const cancelImport = async () => {
    const confirmed = await ctx.openConfirm({
      title: 'Stop the import?',
      content:
        'What is already imported stays in this environment. To import again, you need an empty environment.',
      choices: [{ label: 'Stop import', value: true, intent: 'negative' }],
      cancel: { label: 'Keep importing', value: false },
    });
    if (!confirmed || !running.current) return;
    running.current.abort();
    setView((current) =>
      current.kind === 'importing' ? { ...current, stopping: true } : current,
    );
  };

  return {
    view,
    environment: ctx.environment,
    onChoose: choose,
    onCheckAgain: (name, prepared) =>
      check(name, prepared).catch((error) => {
        ctx.alert(`The checks could not run: ${describeError(error)}`);
      }),
    onImport: startImport,
    onCancel: cancelImport,
    onStartOver: startOver,
  };
}
