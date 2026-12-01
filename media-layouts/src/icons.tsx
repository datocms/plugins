import { ArrowRightLeft, CircleAlert, Pencil, Plus } from 'lucide-react';

// The plugin's icons, from Lucide. They are drawn at 1em, the size of the
// text around them (see the LucideProvider in utils/render.tsx).

/** Adds something */
export const AddIcon = Plus;
/** Edits something */
export const EditIcon = Pencil;
/** Replaces something with another */
export const ReplaceIcon = ArrowRightLeft;
/** A problem */
export const WarningIcon = CircleAlert;
