import {
  LIST_ACTION_GROUP,
  useRegisterActions,
} from 'datocms-react-ui/Actions';
import { Dropdown } from 'datocms-react-ui/Dropdown';
import ButtonTrigger from 'datocms-react-ui/Dropdown/triggers/ButtonTrigger';
import ListArea from 'datocms-react-ui/ListArea';
import MultipleSelectionActionBar from 'datocms-react-ui/MultipleSelectionActionBar';
import Pane from 'datocms-react-ui/Pane';
import Toolbar from 'datocms-react-ui/Toolbar';
import UploadCard from 'datocms-react-ui/UploadCard';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import s from '../entrypoints/styles.module.css';
import { OpenFileIcon, SortIcon } from '../icons';
import { formatBytes, useFormatters } from '../utils/format';
import type { UnusedAsset } from '../utils/unusedAssets';
import PagePane from './PagePane';

export const ASSETS_PER_PAGE = 100;

/** The orders of the grid, with the label of each one in the sort menu */
const SORTS = {
  largest: {
    label: 'Largest first',
    compare: (a: UnusedAsset, b: UnusedAsset) => b.size - a.size,
  },
  smallest: {
    label: 'Smallest first',
    compare: (a: UnusedAsset, b: UnusedAsset) => a.size - b.size,
  },
  name: {
    label: 'Name',
    compare: (a: UnusedAsset, b: UnusedAsset) =>
      a.filename.localeCompare(b.filename),
  },
} as const;

type Sort = keyof typeof SORTS;

const totalSize = (assets: UnusedAsset[]) =>
  assets.reduce((sum, asset) => sum + asset.size, 0);

// Resets the scroll of the pane content that holds the element.
function scrollToTop(element: HTMLElement | null) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (node.scrollTop > 0) {
      node.scrollTop = 0;
    }
  }
}

const openFile = (asset: UnusedAsset) => {
  window.open(asset.url, '_blank', 'noopener,noreferrer');
};

// A card renders again only when its own selection changes.
const AssetCard = memo(function AssetCard({
  asset,
  selected,
  showCheckbox,
  onToggle,
}: {
  asset: UnusedAsset;
  selected: boolean;
  /** "always" once the user has selected an asset, as in the Media Area */
  showCheckbox: 'hover' | 'always';
  onToggle: (id: string) => void;
}) {
  const selection = useMemo(
    () => ({
      selected,
      onSelect: () => onToggle(asset.id),
      checkbox: showCheckbox,
    }),
    [selected, onToggle, asset.id, showCheckbox],
  );
  const actions = useMemo(
    () => [
      { label: 'Open', icon: OpenFileIcon, onClick: () => openFile(asset) },
    ],
    [asset],
  );
  return (
    <UploadCard
      upload={asset.preview}
      // One line: the name ends with an ellipsis, the size always shows.
      caption={{
        text: (
          <span className={s.caption} title={asset.filename}>
            <span className={s.captionName}>{asset.filename}</span>
            <span className={s.captionSize}>{formatBytes(asset.size)}</span>
          </span>
        ),
      }}
      selection={selection}
      actions={actions}
    />
  );
});

type Props = {
  assets: UnusedAsset[];
  onDelete: (selected: UnusedAsset[]) => Promise<void>;
};

export default function AssetReview({ assets, onDelete }: Props) {
  const format = useFormatters();
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('largest');
  // Nothing is selected at first: the user picks what to delete.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const gridRef = useRef<HTMLDivElement>(null);

  const search = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const matching = search
      ? assets.filter((asset) => asset.filename.toLowerCase().includes(search))
      : assets;
    return [...matching].sort(SORTS[sort].compare);
  }, [assets, search, sort]);
  const selected = useMemo(
    () => assets.filter((asset) => selectedIds.has(asset.id)),
    [assets, selectedIds],
  );
  const selectedBytes = useMemo(() => totalSize(selected), [selected]);
  const allBytes = useMemo(() => totalSize(assets), [assets]);
  // The bar keeps its old props while it slides out: Delete reads the
  // current selection, so it never deletes assets that were just deselected.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const allVisibleSelected = visible.every((asset) =>
    selectedIds.has(asset.id),
  );

  const pageCount = Math.max(1, Math.ceil(visible.length / ASSETS_PER_PAGE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * ASSETS_PER_PAGE;
  const cards = visible.slice(start, start + ASSETS_PER_PAGE);

  const goToPage = (nextPage: number) => {
    setPage(nextPage);
    scrollToTop(gridRef.current);
  };

  // The header of the pane keeps the filter open while it has a value, and
  // clears it when the user closes it.
  const filter = useMemo(
    () => ({
      value: query,
      onChange: (nextQuery: string) => {
        setQuery(nextQuery);
        setPage(0);
        scrollToTop(gridRef.current);
      },
    }),
    [query],
  );

  const toggle = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // With a search active, "Select all" adds only the matching assets.
  const selectAllVisible = () =>
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const asset of visible) next.add(asset.id);
      return next;
    });

  useRegisterActions(gridRef, [
    {
      id: 'deleteUnusedAssets.selectAll',
      name: 'Select all',
      group: LIST_ACTION_GROUP,
      shortcut: { key: 'a', mod: true },
      applicable: () => !allVisibleSelected,
      run: selectAllVisible,
    },
  ]);

  return (
    <PagePane
      subtitle={
        search
          ? `${format.count(visible.length)} of ${format.assets(assets.length)}`
          : `${format.assets(assets.length)} · ${formatBytes(allBytes)}`
      }
      display={
        <Dropdown
          triggerComponent={ButtonTrigger}
          tone="ghost"
          icon={SortIcon}
          label={SORTS[sort].label}
        >
          <Dropdown.Menu>
            {(Object.keys(SORTS) as Sort[]).map((key) => (
              <Dropdown.Option
                key={key}
                active={key === sort}
                onPick={() => {
                  setSort(key);
                  goToPage(0);
                }}
              >
                {SORTS[key].label}
              </Dropdown.Option>
            ))}
          </Dropdown.Menu>
        </Dropdown>
      }
      filter={filter}
      footer={
        pageCount > 1 && (
          <Toolbar>
            <Toolbar.Pagination
              currentPage={currentPage}
              perPage={ASSETS_PER_PAGE}
              totalEntries={visible.length}
              onChange={goToPage}
            />
          </Toolbar>
        )
      }
      slideUpToolbar={
        <MultipleSelectionActionBar
          open={selected.length > 0}
          status={{
            id: 'deleteUnusedAssets.selection',
            values: {
              selected: selected.length,
              total: assets.length,
              size: formatBytes(selectedBytes),
            },
          }}
          onDeselectAll={() => setSelectedIds(new Set())}
          actions={[
            !allVisibleSelected && {
              id: 'selectAll',
              label: search
                ? `Select all ${format.count(visible.length)} matches`
                : `Select all ${format.count(assets.length)}`,
              onClick: selectAllVisible,
            },
            {
              id: 'delete',
              label: 'Delete',
              tone: 'primary',
              onClick: () => {
                const current = selectedRef.current;
                return current.length > 0
                  ? onDelete(current)
                  : Promise.resolve();
              },
            },
          ]}
        />
      }
    >
      {/* The area holds the grid, or the blank slate alone: the blank slate
            centers itself in the whole pane content. */}
      <ListArea>
        {visible.length === 0 ? (
          <Pane.FilterBlankSlate />
        ) : (
          <>
            <div ref={gridRef} className={s.grid}>
              {cards.map((asset) => (
                <AssetCard
                  key={asset.id}
                  asset={asset}
                  selected={selectedIds.has(asset.id)}
                  showCheckbox={selected.length > 0 ? 'always' : 'hover'}
                  onToggle={toggle}
                />
              ))}
            </div>
            {/* The selection bar floats over the bottom of the grid: this
                  room lets the last cards scroll above it. */}
            {selected.length > 0 && (
              <div className={s.selectionBarRoom} aria-hidden="true" />
            )}
          </>
        )}
      </ListArea>
    </PagePane>
  );
}
