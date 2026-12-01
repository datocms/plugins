import BlankSlate from 'datocms-react-ui/BlankSlate';
import Callout from 'datocms-react-ui/Callout';
import { Page } from 'datocms-react-ui/Page';
import Pane from 'datocms-react-ui/Pane';
import ProgressBar from 'datocms-react-ui/ProgressBar';
import Spinner from 'datocms-react-ui/Spinner';
import Toolbar from 'datocms-react-ui/Toolbar';
import type { DuplicationProgress } from '../../services/duplicationTypes';
import type { Formatters } from '../../utils/format';
import { pageTitle } from '../pageTitle';
import s from './ProgressView.module.css';

/**
 * Structure describing a single progress update event.
 */
export type ProgressUpdate = DuplicationProgress;

interface ProgressViewProps {
  latestUpdate: ProgressUpdate | undefined;
  progressPercentage: number;
  isAborting: boolean;
  sourceLocale: string;
  targetLocale: string;
  format: Formatters;
  getLocaleLabel: (locale: string) => string;
  onAbort: () => void;
}

export function ProgressView({
  latestUpdate,
  progressPercentage,
  isAborting,
  sourceLocale,
  targetLocale,
  format,
  getLocaleLabel,
  onAbort,
}: ProgressViewProps) {
  const completion = Number.isFinite(progressPercentage)
    ? Math.max(0, Math.min(100, progressPercentage))
    : 0;
  const task = `Duplicating ${getLocaleLabel(sourceLocale)} to ${getLocaleLabel(targetLocale)}`;

  return (
    <Pane
      header={
        <Pane.Header>
          {pageTitle}
          <Pane.Header.Button>
            <Toolbar.Button
              tone="soft"
              label="Stop"
              busy={isAborting}
              onClick={onAbort}
            />
          </Pane.Header.Button>
        </Pane.Header>
      }
    >
      <Page variant="large">
        <Page.Content>
          <Callout title="Keep this page open">
            Leaving the page stops the duplication after the operations in
            progress.
          </Callout>
          {latestUpdate ? (
            <Page.Group title="Progress">
              <div className={s.status} role="status" aria-live="polite">
                <Spinner inline label={false} />
                {isAborting
                  ? 'Stopping after the operations in progress'
                  : task}
                <span className={s.percent}>{format.percent(completion)}</span>
              </div>
              <ProgressBar value={completion / 100} ariaLabel={task} />
              <p className={s.message}>{latestUpdate.message}</p>
            </Page.Group>
          ) : (
            <BlankSlate
              placement="section"
              loading
              title="Starting the duplication"
            />
          )}
        </Page.Content>
      </Page>
    </Pane>
  );
}
