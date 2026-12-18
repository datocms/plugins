import { PICKER_MODAL_HEIGHT } from '../constants';

/** What a browser draws above a page: tabs, address bar, bookmarks */
const BROWSER_CHROME = 125;
/** What the dashboard draws around the picker: margins, title, padding */
const MODAL_CHROME = 137;
/** Under this the picker shows less than one row of assets */
const MIN_PICKER_HEIGHT = 480;
/** A browser window shorter than this is not a real measure */
const MIN_WINDOW_HEIGHT = 400;

/**
 * The height the picker opens at: its full height, or less in a browser
 * window too short to show it whole, so its footer (where the selection is
 * confirmed) stays in view. A frame can't measure the dashboard, so the
 * height of the browser window stands for it.
 */
export function pickerHeightFor(windowHeight: number): number {
  if (!Number.isFinite(windowHeight) || windowHeight < MIN_WINDOW_HEIGHT) {
    return PICKER_MODAL_HEIGHT;
  }
  const room = Math.floor(windowHeight - BROWSER_CHROME - MODAL_CHROME);
  return Math.max(MIN_PICKER_HEIGHT, Math.min(PICKER_MODAL_HEIGHT, room));
}

/** The height a picker was opened at, as its parameters carry it */
export function readPickerHeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return PICKER_MODAL_HEIGHT;
  }
  return Math.max(MIN_PICKER_HEIGHT, Math.min(PICKER_MODAL_HEIGHT, value));
}
