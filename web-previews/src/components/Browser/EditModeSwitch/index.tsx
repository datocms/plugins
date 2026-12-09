import Label from 'datocms-react-ui/Label';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import Toolbar from 'datocms-react-ui/Toolbar';
import Tooltip from 'datocms-react-ui/Tooltip';
import { useId, useRef, useState } from 'react';
import { useTextInk } from '../../../utils/ink';
import styles from './styles.module.css';

type Props = {
  /** The overlays of the page are on */
  pressed: boolean;
  /** Holding Alt in the preview flipped the overlays: they go back on release */
  temporary: boolean;
  onToggle: () => void;
  /**
   * Why the overlays can't change now (the page isn't connected): the switch
   * is then disabled, and its state is unknown
   */
  disabledReason?: string;
  /**
   * The page is loading, so the switch works in a moment: edit mode keeps
   * the room of its hint and of its state, and the bar doesn't move when the
   * page connects
   */
  loading: boolean;
  /** The hint of the Alt key before the switch: not in a narrow bar */
  showHint: boolean;
};

const MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPod|iPhone|iPad/.test(navigator.platform);

const ALT_KEY = MAC ? '⌥' : 'Alt';

/** The label of the switch: it says on or off only once the switch works */
function labelOf(on?: boolean) {
  return on === undefined
    ? 'Visual editing'
    : `Visual editing ${on ? 'on' : 'off'}`;
}

/**
 * The choice of the editor: what the switch shows, but for the time that Alt
 * is held. A page that isn't connected keeps the last choice
 */
function useChoice(pressed: boolean, temporary: boolean, connected: boolean) {
  const chosenNow = temporary ? !pressed : pressed;
  const [lastChoice, setLastChoice] = useState(true);

  if (connected && lastChoice !== chosenNow) {
    setLastChoice(chosenNow);
  }

  return connected ? chosenNow : lastChoice;
}

/**
 * The switch of the click-to-edit overlays, at the right end of the toolbar
 * of a preview: the hint of the Alt key, the switch, then its label. A
 * switch, not a toggle button: on and off read at a glance. The hint writes
 * the key as text (⌥ on a Mac, Alt on the other systems): `Shortcut` draws a
 * key with its modifiers, not a modifier alone.
 */
export function EditModeSwitch({
  pressed,
  temporary,
  onToggle,
  disabledReason,
  loading,
  showHint,
}: Props) {
  const id = useId();
  const descriptionId = useId();

  // A page that isn't connected has no state yet
  const connected = !disabledReason;
  const label = labelOf(connected ? pressed : undefined);
  const chosen = useChoice(pressed, temporary, connected);

  // The hint tells what holding Alt does to the choice of the editor, thus it
  // doesn't change while Alt is held. The Alt gesture belongs to the Content
  // Link script of the website, not to an action of the plugin
  const verb = chosen ? 'hide' : 'show';
  const hint = `Hold ${ALT_KEY} to ${verb}`;
  // A page that loads keeps the room of the hint, which doesn't show. A page
  // that failed has no hint: the switch may stay off limits for long
  const hintHasRoom = showHint && (connected || loading);
  // The label keeps the width of the text of the choice, which stays hidden
  // under it. So the texts of edit mode are exactly as wide as what they
  // say: no room for a longer wording before the hint or after the label.
  // And the bar moves only when the editor changes the choice: not while
  // Alt is held, nor while the page connects
  const labelRoom = connected || loading ? labelOf(chosen) : label;

  // The hint is the start of edit mode in the bar, and the label is its end:
  // their boxes end where their letters do, so the distances of the bar
  // count from the letters
  const hintBox = useRef<HTMLSpanElement>(null);
  const labelBox = useRef<HTMLSpanElement>(null);
  useTextInk(hintBox, hint);
  useTextInk(labelBox, labelRoom);

  // The Tooltip tells why the switch is off limits now: the hint of the Alt
  // key, which works only on a connected page, doesn't show. The switch gets
  // the reason or the hint as its description, from a hidden element (a
  // description reads the text of a hidden element that it points to).
  return (
    <Tooltip label={disabledReason}>
      {/* The Tooltip anchors to a span: the switch takes no ref */}
      <span className={styles.root}>
        {hintHasRoom && (
          <span
            ref={hintBox}
            className={connected ? styles.hint : styles.idleHint}
          >
            <Toolbar.Note>{hint}</Toolbar.Note>
          </span>
        )}
        <SwitchInput
          id={id}
          name="editMode"
          label={
            <Label
              htmlFor={id}
              label={
                <span ref={labelBox} className={styles.stable}>
                  <span>{label}</span>
                  <span className={styles.room}>{labelRoom}</span>
                </span>
              }
            />
          }
          value={pressed}
          onChange={onToggle}
          disabled={Boolean(disabledReason)}
          aria-describedby={descriptionId}
        />
        <span id={descriptionId} hidden>
          {disabledReason ?? `Hold ${MAC ? 'Option' : 'Alt'} to ${verb}`}
        </span>
      </span>
    </Tooltip>
  );
}
