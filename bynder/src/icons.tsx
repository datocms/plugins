import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  AudioLines,
  CircleExclamationPoint,
  EllipsisVertical,
  ExternalLink,
  FileText,
  Film,
  Image,
  Plus,
  RefreshCw,
  Trash,
} from 'lucide-react';
import type { BynderAssetType } from './types';

// The plugin's icons, from Lucide. Like the kit's own icons they are 1em, the
// size of the text around them (see the LucideProvider in utils/render.tsx):
// a component that needs another size sets it.

/** Actions on an asset ("⋮") */
export const EllipsisVerticalIcon = EllipsisVertical;

/** Choose or add assets */
export const PlusIcon = Plus;

/** Remove an asset from the field */
export const TrashIcon = Trash;

/** Replace an asset */
export const ArrowRightArrowLeftIcon = ArrowRightLeft;

/** Move an asset up */
export const ArrowUpIcon = ArrowUp;

/** Move an asset down */
export const ArrowDownIcon = ArrowDown;

/** Copy again what Bynder says about an asset */
export const RefreshIcon = RefreshCw;

/** Open an asset in its portal */
export const ExternalLinkIcon = ExternalLink;

/** The status of an error */
export const CircleExclamationIcon = CircleExclamationPoint;

/** An asset with no picture, or one that fails to load, by its type */
export const TYPE_ICONS: Record<BynderAssetType, typeof Image> = {
  image: Image,
  video: Film,
  document: FileText,
  audio: AudioLines,
};
