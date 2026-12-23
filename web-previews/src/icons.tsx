import {
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Maximize,
  Monitor,
  PanelRight,
  RefreshCw,
  Ruler,
  TriangleAlert,
} from 'lucide-react';

// The plugin's icons, from Lucide. They are drawn at 1em, the size of the
// text around them (see the LucideProvider in utils/render.tsx).
//
// Only icons imported by name belong here: every screen loads this file. The
// lookup of an icon by the name that a viewport stores needs all of Lucide,
// and lives in iconRegistry.ts, for the screens that show viewports.
export const ErrorIcon = CircleAlert;
export const CopyIcon = Copy;
/** Shows for a moment that a copy is done */
export const CopiedIcon = Check;
export const OpenInNewTabIcon = ExternalLink;
export const EyeIcon = Eye;
export const GlobeIcon = Globe;
export const FitIcon = Maximize;
/** The icon of a viewport preset whose icon name is unknown */
export const DisplayIcon = Monitor;
/** The sidebar of the record form */
export const SidebarIcon = PanelRight;
export const ReloadIcon = RefreshCw;
export const CustomSizeIcon = Ruler;
export const WarningIcon = TriangleAlert;
