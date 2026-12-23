import { Dropdown } from 'datocms-react-ui/Dropdown';
import IconTrigger from 'datocms-react-ui/Dropdown/triggers/IconTrigger';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import SmartDate from 'datocms-react-ui/SmartDate';
import TextareaInput from 'datocms-react-ui/TextareaInput';
import type React from 'react';
import { type RefObject, useCallback, useRef, useState } from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClipboardCopyIcon,
  EllipsisVerticalIcon,
  TrashIcon,
} from '../icons';
import styles from './note.module.css';

type noteProps = {
  deleteNotes: (timestamp: string) => void;
  editNotes: (timestamp: string, newValue: string) => void;
  moveNote: (timestamp: string, offset: -1 | 1) => void;
  copyNote: (text: string) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  value: string;
  date: string;
};

/** `Dropdown.Menu`'s default distance from its trigger, in pixels */
const MENU_OFFSET = 4;
/** The room the kit's menu keeps from the edge of the frame, in pixels */
const MENU_EDGE_ROOM = 30;

/** The open note menu the frame keeps room for (one is open at a time) */
let roomHolder: HTMLElement | null = null;

/**
 * The panel's frame is only as tall as its notes, and the kit fits an open
 * menu inside the frame, so the menu of a single note would scroll in a
 * sliver. While a menu is open, the frame keeps room for all of it under its
 * trigger: the auto-resizer grows the frame, and shrinks it back once the
 * menu closes. The kit fills the menu's portal right after setting its ref.
 */
function useMenuRoom(footer: RefObject<HTMLElement | null>) {
  const openMenu = useRef<HTMLElement | null>(null);

  return useCallback(
    (menu: HTMLDivElement | null) => {
      const root = document.documentElement;
      if (openMenu.current && roomHolder === openMenu.current) {
        roomHolder = null;
        root.style.minHeight = '';
      }
      openMenu.current = menu;
      if (!menu) return;

      queueMicrotask(() => {
        const trigger =
          footer.current?.querySelector('[aria-haspopup]') ?? footer.current;
        if (!trigger || !menu.isConnected) return;
        const panel = menu.querySelector('[role="menu"]') ?? menu;
        const bottom = trigger.getBoundingClientRect().bottom + window.scrollY;
        roomHolder = menu;
        root.style.minHeight = `${Math.ceil(
          bottom + MENU_OFFSET + panel.scrollHeight + MENU_EDGE_ROOM,
        )}px`;
      });
    },
    [footer],
  );
}

const Note: React.FC<noteProps> = (props) => {
  const [textAreaValue, setTextAreaValue] = useState(props.value);
  const noteDate = props.date;
  const footer = useRef<HTMLDivElement>(null);
  const menuRef = useMenuRoom(footer);

  return (
    <FieldWrapper
      label="Note"
      labelExtras={{ hidden: true }}
      container={{
        className: styles.note,
        trailing: (
          <div ref={footer} className={styles.footer}>
            <SmartDate value={noteDate} />
            <Dropdown
              triggerComponent={IconTrigger}
              icon={EllipsisVerticalIcon}
            >
              <Dropdown.Menu ref={menuRef} placement="bottom-end">
                {props.canMoveUp && (
                  <Dropdown.Option
                    icon={<ArrowUpIcon />}
                    onPick={() => props.moveNote(noteDate, -1)}
                  >
                    Move up
                  </Dropdown.Option>
                )}
                {props.canMoveDown && (
                  <Dropdown.Option
                    icon={<ArrowDownIcon />}
                    onPick={() => props.moveNote(noteDate, 1)}
                  >
                    Move down
                  </Dropdown.Option>
                )}
                <Dropdown.Option
                  icon={<ClipboardCopyIcon />}
                  disabled={
                    textAreaValue.trim() === ''
                      ? { reason: 'The note is empty.' }
                      : undefined
                  }
                  onPick={() => props.copyNote(textAreaValue)}
                >
                  Copy to clipboard
                </Dropdown.Option>
                <Dropdown.Separator />
                <Dropdown.Option
                  icon={<TrashIcon />}
                  alert
                  onPick={() => props.deleteNotes(noteDate)}
                >
                  Delete note
                </Dropdown.Option>
              </Dropdown.Menu>
            </Dropdown>
          </div>
        ),
      }}
    >
      <TextareaInput
        placeholder="Check the image credits"
        value={textAreaValue}
        onChange={(value) => setTextAreaValue(value ?? '')}
        onBlur={() => props.editNotes(noteDate, textAreaValue)}
      />
    </FieldWrapper>
  );
};

export default Note;
