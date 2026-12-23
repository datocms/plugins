import {
  ArrowDownWideNarrow,
  CircleAlert,
  ExternalLink,
  Image,
} from 'lucide-react';

// The plugin's icons, from Lucide. They are drawn at 1em, the size of the
// text around them (see the LucideProvider in utils/render.tsx).

/** The media area: the icon of the assets */
export const ImageIcon = Image;
/** The status of an error */
export const CircleAlertIcon = CircleAlert;
/** Opens an asset's file in a new tab */
export const OpenFileIcon = ExternalLink;
/** The order of the list */
export const SortIcon = ArrowDownWideNarrow;
