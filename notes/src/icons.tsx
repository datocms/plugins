import {
  ArrowDown,
  ArrowUp,
  ClipboardCopy,
  EllipsisVertical,
  Plus,
  Trash,
} from 'lucide-react';

// The icons of the plugin, from Lucide. They are drawn at 1em, the size of the
// text around them (see the LucideProvider in utils/render.tsx).

/** Add a note */
export const PlusIcon = Plus;

/** The actions of a note ("⋮") */
export const EllipsisVerticalIcon = EllipsisVertical;

/** Move a note up */
export const ArrowUpIcon = ArrowUp;

/** Move a note down */
export const ArrowDownIcon = ArrowDown;

/** Copy a note to the clipboard */
export const ClipboardCopyIcon = ClipboardCopy;

/** Delete a note */
export const TrashIcon = Trash;
