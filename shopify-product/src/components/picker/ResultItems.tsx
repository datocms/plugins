import { DisclosureChevron } from 'datocms-react-ui/Chevron';
import EntityRow from 'datocms-react-ui/EntityRow';
import IdText from 'datocms-react-ui/IdText';
import MediaCard from 'datocms-react-ui/MediaCard';
import Pill from 'datocms-react-ui/Pill';
import ProgressBar from 'datocms-react-ui/ProgressBar';
import type {
  RowSelection,
  TableColumn,
  TableFirstCell,
} from 'datocms-react-ui/Table';
import StatusCell from 'datocms-react-ui/Table/cells/StatusCell';
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import { KindIcon } from '../../icons';
import {
  availability,
  formatCount,
  isUntitled,
  nodeImage,
  nodeKind,
  nodeTitle,
  pluralize,
} from '../../lib/format';
import { ALREADY_IN_FIELD_MESSAGE } from '../../lib/pickerSearch';
import type { ShopifyClient } from '../../lib/shopifyClient';
import { DEFAULT_VARIANT_TITLE } from '../../lib/titles';
import type {
  CollectionSummary,
  ProductSummary,
  ShopifyKind,
  ShopifyNode,
  VariantSummary,
} from '../../types';
import AvailabilityBadge, {
  availabilityDotTone,
  availabilityText,
} from '../shared/AvailabilityBadge';
import PriceTag, { nodePrice } from '../shared/PriceTag';
import Thumbnail from '../shared/Thumbnail';
import styles from './ResultsPane.module.css';
import { ITEM_ATTRIBUTE } from './useKeepFocus';
import type { PickerView } from './usePickerView';

// ---------------------------------------------------------------------------
// What an item needs, and whether it can be picked
// ---------------------------------------------------------------------------

/** Everything an item needs to render and act, shared by every section. */
export type ItemEnv = {
  kind: ShopifyKind;
  view: PickerView;
  locale: string;
  inventory: boolean;
  multiple: boolean;
  /** Something is selected: the cards' checkboxes stay visible. */
  hasSelection: boolean;
  /**
   * The items are the last results while a new search, filter, sort or
   * market loads: they show as unavailable, and only an open product can
   * close.
   */
  stale: boolean;
  client: ShopifyClient;
  contextKey: string;
  /** Why unselected items can't be picked (the selection is full), or null. */
  disabledReason: string | null;
  /** Variant mode: why sold-out variants can't be picked right now, or null. */
  soldOutReason: string | null;
  isSelected: (node: ShopifyNode) => boolean;
  /** Already in the field (Replace): shown selected, and can't be picked. */
  isUnavailable: (node: ShopifyNode) => boolean;
  selectedVariants: (productId: string) => number;
  expandedId: string | null;
  pendingId: string | null;
  pick: (node: ShopifyNode) => void;
  /** Gives selected entries without a node the matching loaded nodes. */
  hydrate: (nodes: readonly ShopifyNode[]) => void;
  activateProduct: (product: ProductSummary) => void;
};

export type ItemSelectionState = {
  selected: boolean;
  multiple: boolean;
  /** Why the item can't be picked (the selection is full), or null. */
  disabledReason: string | null;
  /**
   * Already in the field (Replace): shown selected, but it can't be picked,
   * and `disabledReason` says why.
   */
  locked?: boolean;
  /**
   * From the previous query while the new one loads (`ItemEnv.stale`): it
   * shows its state, but it can't be picked or opened.
   */
  stale?: boolean;
};

/** Items already in the field show as selected, and say why they're locked. */
export function lockedState(multiple: boolean): ItemSelectionState {
  return {
    selected: true,
    multiple,
    disabledReason: ALREADY_IN_FIELD_MESSAGE,
    locked: true,
  };
}

/**
 * Whether the item can't be picked now. A full selection only blocks items
 * that aren't selected (and products that open variants never are blocked);
 * items already in the field, and the last results while new ones load,
 * always are.
 */
export function isItemDisabled(
  state: Pick<
    ItemSelectionState,
    'selected' | 'disabledReason' | 'locked' | 'stale'
  >,
  expandable = false,
): boolean {
  if (state.stale) return true;
  if (!state.disabledReason) return false;
  return state.locked === true || (!state.selected && !expandable);
}

/** The props that mark an item, for the focus that follows Load more. */
export const ITEM_PROPS = { [ITEM_ATTRIBUTE]: '' };

/** The pill of an item already in the field (Replace). */
const IN_FIELD_LABEL = 'In this field';

/** The name of a card whose node has no title. */
const UNTITLED_LABEL = 'Untitled';

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** `"Black / M"`; a product's only variant reads as its title. */
export function variantLabel(variant: VariantSummary): string {
  const values = variant.selectedOptions
    .map((option) => option.value.trim())
    .filter((value) => value && value !== DEFAULT_VARIANT_TITLE);
  if (values.length > 0) return values.join(' / ');
  const title = variant.title.trim();
  return title && title !== DEFAULT_VARIANT_TITLE
    ? title
    : variant.product.title;
}

/** `"8 variants"` for a product with several, else null. */
function variantsLabel(product: ProductSummary, locale: string): string | null {
  const count = product.variantsCount?.count;
  return typeof count === 'number' && count > 1
    ? pluralize(count, 'variant', 'variants', locale)
    : null;
}

/** `"Vendor · product type"`, as in the field editor's rows. */
function productDetails(product: ProductSummary): string {
  return [product.vendor, product.productType]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ');
}

/** The code that matched a search, shown under the product. */
export type ItemNote = { label: string; code: string };

function Note({ note }: { note: ItemNote }) {
  return (
    <span>
      {note.label} <IdText id={note.code} />
    </span>
  );
}

/**
 * A fact about the product, "2 selected", under its variant count: the
 * neutral tone.
 */
function SelectedVariantsPill({
  count,
  locale,
}: {
  count: number;
  locale: string;
}) {
  if (count <= 0) return null;
  return <Pill>{`${formatCount(count, locale)} selected`}</Pill>;
}

// ---------------------------------------------------------------------------
// Grid: cards
// ---------------------------------------------------------------------------

/**
 * The card's media button has no props for these states: they are set on
 * the button the card renders (the one its caption names), after each
 * render.
 */
function useCardButtonState(
  card: RefObject<HTMLElement | null>,
  attributes: Record<string, string | undefined>,
) {
  useLayoutEffect(() => {
    const button = card.current?.querySelector('button[aria-labelledby]');
    if (!button) return;
    for (const [name, value] of Object.entries(attributes)) {
      if (value === undefined) button.removeAttribute(name);
      else button.setAttribute(name, value);
    }
  });
}

type CardProps = {
  state: ItemSelectionState;
  /** Something is selected: the checkbox shows on every card. */
  hasSelection: boolean;
  onActivate: () => void;
};

/**
 * The kit names a card's button and checkbox by its caption, which holds
 * the handle here: they are named by the name in the body instead (and by
 * the handle too, for a node without a title), after each render.
 */
function useCardLabel(card: RefObject<HTMLElement | null>, labelledBy: string) {
  useLayoutEffect(() => {
    const controls = card.current?.querySelectorAll(
      'button[aria-labelledby], input[aria-labelledby]',
    );
    for (const control of controls ?? []) {
      control.setAttribute('aria-labelledby', labelledBy);
    }
  });
}

/**
 * The caption of a card: the handle, in the subtle ink, under the name in the
 * card's body. Its own block keeps it on the left, under the body, also when
 * the caption has nothing else (single fields).
 */
function HandleCaption({ id, handle }: { id: string; handle: string }) {
  return (
    <span id={id} className={styles.caption}>
      <IdText id={handle} />
    </span>
  );
}

/**
 * The card around an item's media and body. Multiple fields: a checkbox in
 * the caption, except on the cards a full selection blocks. Single fields: a
 * click on the card resolves the picker. Items that can't be picked show
 * their state only, with the subtle caption; items already in the field
 * (Replace) are disabled cards, never selected, so only the current choice
 * has the selected border. `onOpen` (a product that opens its variants)
 * replaces the selection: the product itself is never picked, so its card
 * isn't selectable, and it tells it's open through `aria-expanded`, the
 * chevron in its caption and the panel under its row. While the results are
 * stale, only an open product's card still acts: it closes.
 */
function PickCard({
  cardRef,
  ids,
  handle,
  state,
  hasSelection,
  onActivate,
  open,
  children,
}: CardProps & {
  cardRef: RefObject<HTMLDivElement | null>;
  ids: CardIds;
  handle: string;
  open?: { onOpen: () => void; expanded: boolean };
  children: ReactNode;
}) {
  const text = <HandleCaption id={ids.handle} handle={handle} />;
  if (open) {
    const waits = state.stale === true && !open.expanded;
    const chevron = <DisclosureChevron open={open.expanded} />;
    return waits ? (
      <MediaCard
        ref={cardRef}
        caption={{ text, muted: true }}
        captionAction={chevron}
      >
        {children}
      </MediaCard>
    ) : (
      <MediaCard
        ref={cardRef}
        caption={{ text, muted: true }}
        captionAction={chevron}
        onClick={open.onOpen}
      >
        {children}
      </MediaCard>
    );
  }
  if (state.locked) {
    return (
      <MediaCard ref={cardRef} caption={{ text, muted: true }} disabled>
        {children}
      </MediaCard>
    );
  }
  const disabled = isItemDisabled(state);
  const common = { ref: cardRef, caption: { text, muted: true } };
  const onSelect = disabled ? undefined : onActivate;
  // The selection is full: the cards it blocks show no empty checkbox.
  const full = !state.selected && state.disabledReason !== null;
  if (state.multiple && !full) {
    return (
      <MediaCard
        {...common}
        selection={{
          selected: state.selected,
          onSelect,
          checkbox: hasSelection ? 'always' : 'hover',
        }}
      >
        {children}
      </MediaCard>
    );
  }
  return (
    <MediaCard {...common} selection={{ selected: state.selected, onSelect }}>
      {children}
    </MediaCard>
  );
}

/** The ids of a card's name and handle, which name its controls. */
type CardIds = { title: string; handle: string };

/** The ids of a card, with its controls named after them. */
function useCardIds(
  card: RefObject<HTMLElement | null>,
  node: ProductSummary | CollectionSummary,
): CardIds {
  const title = useId();
  const handle = useId();
  useCardLabel(card, isUntitled(node) ? `${title} ${handle}` : title);
  return { title, handle };
}

/** Whether the card can't act now: its name shows in the subtle ink. */
function isCardInactive(
  state: ItemSelectionState,
  expandable: Expandable | null = null,
): boolean {
  if (expandable) return state.stale === true && !expandable.expanded;
  return state.locked === true || isItemDisabled(state);
}

/**
 * The body of a card, under its media: the name, then one line of details,
 * as an `EntityRow` in a card. A node without a title says so here, and its
 * handle is in the caption. The name of a card that can't act is subtle.
 */
function CardBody({
  node,
  ids,
  inactive,
  afterTitle,
  children,
}: {
  node: ProductSummary | CollectionSummary;
  ids: CardIds;
  inactive: boolean;
  afterTitle?: ReactNode;
  children?: ReactNode;
}) {
  const untitled = isUntitled(node);
  const name = untitled ? UNTITLED_LABEL : node.title;
  const title = (
    <span
      id={ids.title}
      className={untitled || inactive ? styles.subtle : undefined}
    >
      {name}
    </span>
  );
  return (
    <div className={styles.body}>
      <EntityRow layout="row" title={title} afterTitle={afterTitle}>
        {children}
      </EntityRow>
    </div>
  );
}

/** Parts of a line of details, with a middle dot between them. */
function Facts({ children }: { children: ReactNode[] }) {
  const parts = children.filter(Boolean);
  return (
    <>
      {parts.map((part, index) => (
        // The parts never move: their place is their key.
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
        <Fragment key={index}>
          {index > 0 && ' · '}
          {part}
        </Fragment>
      ))}
    </>
  );
}

/** Variant mode: a product with several variants opens them in a panel. */
export type Expandable = { expanded: boolean; panelId: string };

export type ProductCardProps = CardProps & {
  product: ProductSummary;
  locale: string;
  inventory: boolean;
  /** Variant mode: how many of its variants are selected. */
  selectedVariants: number;
  /** The code that matched the search (SKU or barcode). */
  note: ItemNote | null;
  expandable: Expandable | null;
  /** Its only variant loads before it's picked. */
  busy: boolean;
};

/**
 * A product in the grid: its picture, then its name and what the editor
 * compares before picking (the price, the availability when it isn't plain
 * "Available", the variants a product opens), and its handle as the
 * caption. The body is an accepted deviation from MediaCard, whose children
 * are only the media (the redesign brief keeps it on purpose): the grid is
 * the picker's default view, and its cards showed these before the
 * redesign. The states the card can't show itself ("2 selected", "In this
 * field") follow the name. The vendor, the type and the stock stay in the
 * list view and the filters.
 */
export function ProductCard(props: ProductCardProps) {
  const { product, state, expandable, busy } = props;
  const cardRef = useRef<HTMLDivElement>(null);
  useCardButtonState(cardRef, {
    'aria-expanded': expandable ? String(expandable.expanded) : undefined,
    'aria-controls': expandable?.expanded ? expandable.panelId : undefined,
    'aria-current':
      !state.multiple && state.selected && !state.locked ? 'true' : undefined,
    'aria-busy': busy ? 'true' : undefined,
  });
  const ids = useCardIds(cardRef, product);
  const name = nodeTitle(product);
  const price = nodePrice(product);
  const status = availability(product, { inventory: props.inventory });
  const pills =
    props.selectedVariants > 0 || state.locked ? (
      <>
        <SelectedVariantsPill
          count={props.selectedVariants}
          locale={props.locale}
        />
        {state.locked && <Pill>{IN_FIELD_LABEL}</Pill>}
      </>
    ) : undefined;

  return (
    <div className={styles.item} {...ITEM_PROPS}>
      <PickCard
        {...props}
        cardRef={cardRef}
        ids={ids}
        handle={product.handle}
        open={
          expandable
            ? { onOpen: props.onActivate, expanded: expandable.expanded }
            : undefined
        }
      >
        <Thumbnail
          image={product.featuredImage}
          fit="contain"
          fallback={<KindIcon kind="product" />}
          className={styles.media}
        />
        <CardBody
          node={product}
          ids={ids}
          inactive={isCardInactive(state, expandable)}
          afterTitle={pills}
        >
          <Facts>
            {[
              props.note && <Note key="note" note={props.note} />,
              price && (
                <PriceTag
                  key="price"
                  price={price}
                  locale={props.locale}
                  align="start"
                />
              ),
              status.tone !== 'success' && (
                <AvailabilityBadge
                  key="availability"
                  node={product}
                  locale={props.locale}
                  inventory={props.inventory}
                />
              ),
              expandable && variantsLabel(product, props.locale),
            ]}
          </Facts>
        </CardBody>
        {busy && <ProgressBar placement="edge" ariaLabel={`Loading ${name}`} />}
      </PickCard>
    </div>
  );
}

export type CollectionCardProps = CardProps & {
  collection: CollectionSummary;
  /**
   * Show the image band. Off when no collection on the page has an image, so
   * cards aren't mostly empty swatches.
   */
  withMedia: boolean;
};

export function CollectionCard(props: CollectionCardProps) {
  const { collection, state } = props;
  const cardRef = useRef<HTMLDivElement>(null);
  const ids = useCardIds(cardRef, collection);
  useCardButtonState(cardRef, {
    'aria-current':
      !state.multiple && state.selected && !state.locked ? 'true' : undefined,
  });
  return (
    <div className={styles.item} {...ITEM_PROPS}>
      <PickCard
        {...props}
        cardRef={cardRef}
        ids={ids}
        handle={collection.handle}
      >
        {props.withMedia && (
          <Thumbnail
            image={collection.image}
            fallback={<KindIcon kind="collection" />}
            className={styles.mediaWide}
          />
        )}
        <CardBody
          node={collection}
          ids={ids}
          inactive={isCardInactive(state)}
          afterTitle={state.locked ? <Pill>{IN_FIELD_LABEL}</Pill> : undefined}
        />
      </PickCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// List: the columns of the tables
// ---------------------------------------------------------------------------

/** What a row of a table shows: a product, a variant or a collection. */
export type ResultRow = {
  node: ShopifyNode;
  locale: string;
  inventory: boolean;
  /** Already in the field (Replace). */
  inField: boolean;
  note: ItemNote | null;
  /** Variant mode: how many variants of the product are selected. */
  selectedVariants: number;
  /** SKU matches name each variant with its product. */
  showProduct: boolean;
  /** A collection whose title another one shares: its handle shows. */
  showHandle: boolean;
  /**
   * Why the row can't be picked, when nothing else says it: a sold-out
   * variant while "Available for sale" applies. A full selection is told
   * after the count in the footer, and items already in the field carry
   * their pill.
   */
  reason: string | null;
};

function rowTitle(row: ResultRow): string {
  const { node } = row;
  if (node.__typename !== 'ProductVariant') return nodeTitle(node);
  return row.showProduct ? nodeTitle(node) : variantLabel(node);
}

function rowDetails(row: ResultRow): string {
  const { node } = row;
  if (node.__typename === 'Product') return productDetails(node);
  return node.__typename === 'Collection' && row.showHandle ? node.handle : '';
}

function NameCell({ row }: { row: ResultRow }) {
  const details = rowDetails(row);
  const before = Boolean(details || row.note);
  return (
    <span className={styles.name}>
      <EntityRow
        layout="row"
        image={
          <Thumbnail
            image={nodeImage(row.node)}
            fallback={<KindIcon kind={nodeKind(row.node)} />}
          />
        }
        // Similar products differ at the end of their names: they wrap.
        multilineTitle
        title={rowTitle(row)}
        afterTitle={row.inField ? <Pill>{IN_FIELD_LABEL}</Pill> : undefined}
      >
        {before || row.reason ? (
          <>
            {details}
            {details && row.note && ' · '}
            {row.note && <Note note={row.note} />}
            {before && row.reason && ' · '}
            {row.reason}
          </>
        ) : undefined}
      </EntityRow>
    </span>
  );
}

/**
 * The SKU (or barcode) of a variant, or of a product's only variant; empty
 * without one. Products with several variants leave it empty too: the
 * Variants column counts them.
 */
function SkuCell({ node }: { node: ShopifyNode }) {
  let code = '';
  if (node.__typename === 'ProductVariant') {
    code = node.sku?.trim() || node.barcode?.trim() || '';
  } else if (node.__typename === 'Product' && node.variantsCount?.count === 1) {
    code = node.sku?.trim() ?? '';
  }
  return code ? <IdText id={code} /> : null;
}

/** The count, and under it how many of them are selected. */
function VariantsCell({ row }: { row: ResultRow }) {
  if (row.node.__typename !== 'Product') return null;
  const label = variantsLabel(row.node, row.locale);
  return (
    <span className={styles.stack}>
      {label}
      <SelectedVariantsPill count={row.selectedVariants} locale={row.locale} />
    </span>
  );
}

function PriceCell({ row }: { row: ResultRow }) {
  const price = nodePrice(row.node);
  return price ? (
    <PriceTag price={price} locale={row.locale} align="start" />
  ) : null;
}

function AvailabilityCell({ row }: { row: ResultRow }) {
  const status = availability(row.node, { inventory: row.inventory });
  if (!status.label) return null;
  return (
    <StatusCell tone={availabilityDotTone(status.tone)}>
      {availabilityText(status, row.locale)}
    </StatusCell>
  );
}

function nameColumn(label: string): TableColumn<ResultRow> {
  return {
    name: 'name',
    label,
    // The image, the title and the details: two lines of their own.
    truncate: false,
    minWidth: 200,
    renderCell: (row) => <NameCell row={row} />,
  };
}

const SKU_COLUMN: TableColumn<ResultRow> = {
  name: 'sku',
  label: 'SKU',
  priority: 1,
  renderCell: (row) => <SkuCell node={row.node} />,
};

const PRICE_COLUMN: TableColumn<ResultRow> = {
  name: 'price',
  label: 'Price',
  priority: 3,
  renderCell: (row) => <PriceCell row={row} />,
};

const AVAILABILITY_COLUMN: TableColumn<ResultRow> = {
  name: 'availability',
  label: 'Availability',
  priority: 2,
  renderCell: (row) => <AvailabilityCell row={row} />,
};

/** Products, and in variant mode their variants under them. */
export const PRODUCT_COLUMNS: TableColumn<ResultRow>[] = [
  nameColumn('Name'),
  SKU_COLUMN,
  {
    name: 'variants',
    label: 'Variants',
    // The count, and the pill of the selected ones under it.
    truncate: false,
    renderCell: (row) => <VariantsCell row={row} />,
  },
  PRICE_COLUMN,
  AVAILABILITY_COLUMN,
];

// The price column fits a range ("€10.00 – €100.00"), and the SKU column a
// whole SKU: related ones differ only at the end ("sku-managed-1").
export const PRODUCT_LAYOUT = {
  columns: [
    { name: 'name', width: 3.2 },
    { name: 'sku', width: 1.8 },
    { name: 'variants', width: 1.2 },
    { name: 'price', width: 2.2 },
    { name: 'availability', width: 1.6 },
  ],
};

/** The variants of one product, or the variants that matched a SKU. */
export const VARIANT_COLUMNS: TableColumn<ResultRow>[] = [
  nameColumn('Variant'),
  SKU_COLUMN,
  PRICE_COLUMN,
  AVAILABILITY_COLUMN,
];

export const VARIANT_LAYOUT = {
  columns: [
    { name: 'name', width: 2.6 },
    { name: 'sku', width: 2 },
    { name: 'price', width: 1.4 },
    { name: 'availability', width: 1.6 },
  ],
};

export const COLLECTION_COLUMNS: TableColumn<ResultRow>[] = [
  nameColumn('Name'),
];

export const COLLECTION_LAYOUT = { columns: [{ name: 'name', width: 1 }] };

/** A table's layout is kept per browser, under the plugin's name. */
export const PRODUCT_COLUMNS_STORAGE_KEY =
  'datocms-plugin-shopify-product:picker-columns';

// ---------------------------------------------------------------------------
// List: how a row picks
// ---------------------------------------------------------------------------

export function resultRow(
  node: ShopifyNode,
  env: Pick<ItemEnv, 'locale' | 'inventory'>,
  extra: Partial<
    Pick<
      ResultRow,
      | 'inField'
      | 'note'
      | 'selectedVariants'
      | 'showProduct'
      | 'showHandle'
      | 'reason'
    >
  > = {},
): ResultRow {
  return {
    node,
    locale: env.locale,
    inventory: env.inventory,
    inField: extra.inField ?? false,
    note: extra.note ?? null,
    selectedVariants: extra.selectedVariants ?? 0,
    showProduct: extra.showProduct ?? false,
    showHandle: extra.showHandle ?? false,
    reason: extra.reason ?? null,
  };
}

/** The props of a `Table.Row` that pick it, open it or show its state. */
export type RowBehavior = {
  selection?: RowSelection;
  muted?: boolean;
  fetching?: boolean;
  firstCell?: TableFirstCell;
} & (
  | { onOpen: () => void; active?: boolean }
  | { onOpen?: never; active?: never }
);

/** What a click on a checkbox that can't change does: nothing. */
const noop = () => {};

/**
 * Multiple fields: the row's checkbox (a click on the row toggles it).
 * Single fields: a click, Enter or Space picks the row, and the current
 * choice is the active row. Items already in the field are muted, with their
 * pill. A product with several variants (variant mode) opens them instead,
 * from the row or the chevron: in a multiple field its checkbox can't be
 * changed, and is ticked while some of its variants are selected. While the
 * results are stale, the rows can't be picked, and only an open product can
 * close.
 */
export function rowBehavior(
  state: ItemSelectionState,
  onActivate: () => void,
  options: {
    expandable?: { open: boolean; onToggle: () => void; busy?: boolean };
    busy?: boolean;
  } = {},
): RowBehavior {
  const { expandable } = options;
  if (expandable) {
    const waits = state.stale === true && !expandable.open;
    const firstCell: TableFirstCell = {
      expandable: waits
        ? { open: false, onToggle: expandable.onToggle, disabled: true }
        : {
            open: expandable.open,
            onToggle: expandable.onToggle,
            busy: expandable.busy,
          },
    };
    // Its variants are picked, not the product: the checkbox only shows
    // whether some of them are.
    const selection = state.multiple
      ? { selected: state.selected, onSelect: noop, disabled: true }
      : undefined;
    return waits
      ? { selection, firstCell }
      : { selection, onOpen: expandable.onToggle, firstCell };
  }
  const disabled = isItemDisabled(state);
  const shared = { muted: state.locked === true, fetching: options.busy };
  if (state.multiple) {
    return {
      ...shared,
      selection: { selected: state.selected, onSelect: onActivate, disabled },
    };
  }
  return disabled
    ? shared
    : { ...shared, onOpen: onActivate, active: state.selected };
}
