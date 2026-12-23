import BlankSlate from 'datocms-react-ui/BlankSlate';
import { FileMagnifyingGlassIcon } from '../../icons';
import { type Copy, STRINGS } from './copy';

/**
 * Before the first search: what shows here, and that nothing changes before
 * the review (and that unpublished records aren't searched, when they
 * aren't). The icon is the one of the page's navigation tab.
 */
export function IdleState({
  copy,
  enterToSearch,
}: {
  copy: Copy;
  enterToSearch: boolean;
}) {
  return (
    <BlankSlate
      placement="area"
      icon={<FileMagnifyingGlassIcon />}
      title={STRINGS.idleTitle}
      description={copy.idleLine(enterToSearch) ?? undefined}
    />
  );
}
