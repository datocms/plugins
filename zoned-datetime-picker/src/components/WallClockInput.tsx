import type { RenderFieldExtensionCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import DateTimeInput from 'datocms-react-ui/DateTimeInput';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { instantOfWallClock, wallClockOfInstant } from '../utils/datetime';

/** The space between the field and its calendar */
const CALENDAR_GAP = 12;

/** The space under the calendar, for its shadow */
const CALENDAR_SHADOW = 24;

/** The most frames to wait for the calendar to move under the field */
const MAX_PLACEMENT_FRAMES = 30;

/**
 * The open calendar of the input, and the floating element that places it.
 * The calendar is in a portal, and can mount after the input opens.
 */
function findOpenCalendar(wrapper: HTMLElement) {
  const calendar = document.querySelector<HTMLElement>(
    '.DateTimeInput__date-popper',
  );
  const floating = calendar?.parentElement;
  if (!calendar || !floating) return null;
  if (!wrapper.querySelector('.DateTimeInput.is-open')) return null;
  return { calendar, floating };
}

/** The height of the frame that holds the calendar under the field */
function frameHeightFor(wrapper: HTMLElement, calendar: HTMLElement) {
  return Math.ceil(
    wrapper.getBoundingClientRect().bottom +
      window.scrollY +
      CALENDAR_GAP +
      calendar.offsetHeight +
      CALENDAR_SHADOW,
  );
}

/**
 * Gives the calendar of the input room in the frame.
 *
 * The calendar floats under the field, out of the flow of the page, and the
 * frame is only as tall as the field. Without room under the field, the
 * calendar would open above it, where the frame cuts it off. So while the
 * calendar is open, the frame grows to hold it under the field, and the
 * calendar stays hidden until it sits there. When it closes, the
 * auto-resizer fits the frame to the field again.
 *
 * @param wrapperRef - The element around the input
 * @param sizing - The sizing methods of the ctx of the field extension
 */
function useCalendarRoom(
  wrapperRef: RefObject<HTMLDivElement | null>,
  {
    startAutoResizer,
    stopAutoResizer,
    updateHeight,
  }: Pick<
    RenderFieldExtensionCtx,
    'startAutoResizer' | 'stopAutoResizer' | 'updateHeight'
  >,
) {
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    let isOpen = false;
    let stopWaiting = () => {};

    const showWhenPlaced = (floating: HTMLElement, calendar: HTMLElement) => {
      let frames = 0;
      const check = () => {
        const isUnderField =
          calendar.getBoundingClientRect().top >=
          wrapper.getBoundingClientRect().bottom;
        if (isUnderField || ++frames > MAX_PLACEMENT_FRAMES) {
          floating.style.visibility = '';
          return;
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    };

    // The frame is too short for the calendar: hide it, grow the frame, and
    // show it again once the frame has room and the calendar sits under the
    // field
    const growFor = (
      floating: HTMLElement,
      calendar: HTMLElement,
      height: number,
    ) => {
      stopAutoResizer();
      floating.style.visibility = 'hidden';
      const onResize = () => {
        if (window.innerHeight < height) return;
        stopWaiting();
        showWhenPlaced(floating, calendar);
      };
      window.addEventListener('resize', onResize);
      stopWaiting = () => {
        window.removeEventListener('resize', onResize);
        stopWaiting = () => {};
      };
      updateHeight(height);
    };

    const update = () => {
      const open = findOpenCalendar(wrapper);
      if (Boolean(open) === isOpen) return;
      isOpen = Boolean(open);
      stopWaiting();

      if (!open) {
        requestAnimationFrame(startAutoResizer);
        return;
      }

      const { calendar, floating } = open;
      const height = frameHeightFor(wrapper, calendar);
      if (window.innerHeight < height) {
        growFor(floating, calendar, height);
      } else if (floating.style.visibility === 'hidden') {
        showWhenPlaced(floating, calendar);
      }
    };

    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      observer.disconnect();
      stopWaiting();
    };
  }, [wrapperRef, startAutoResizer, stopAutoResizer, updateHeight]);
}

/**
 * The date and time of the field: a wall clock of the time zone of the
 * field, with the calendar and the date settings of the user.
 *
 * The kit's `DateTimeInput` edits an instant, in the time zone of the date
 * settings of its `Canvas`, and has a menu that only shows the same instant
 * in another zone. The field stores a wall clock and its own zone, which the
 * zone select next to the input picks. Thus the input sits in a `Canvas`
 * whose time zone, and the time zone of the project, are the zone of the
 * field: it shows and writes the wall clock of that zone, and has no menu of
 * its own.
 *
 * @param ctx - The ctx of the field extension
 * @param timeZone - The IANA time zone of the field
 * @param dateTime - The wall-clock date-time (no offset), or `null`
 * @param disabled - The field cannot change
 * @param onChange - Gets the new wall-clock date-time, or `null` when cleared
 */
export const WallClockInput = ({
  ctx,
  timeZone,
  dateTime,
  disabled,
  onChange,
}: {
  ctx: RenderFieldExtensionCtx;
  timeZone: string;
  dateTime: string | null;
  disabled: boolean;
  onChange: (dateTime: string | null) => void;
}) => {
  const zonedCtx = useMemo<RenderFieldExtensionCtx>(
    () => ({
      ...ctx,
      // The outer Canvas already pads the frame
      bodyPadding: [0, 0, 0, 0],
      ui: { ...ctx.ui, timezone: timeZone },
      site: {
        ...ctx.site,
        attributes: { ...ctx.site.attributes, timezone: timeZone },
      },
    }),
    [ctx, timeZone],
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  useCalendarRoom(wrapperRef, ctx);

  return (
    <div ref={wrapperRef}>
      {/* The outer Canvas resizes the frame. The input keys on the zone: it
          reads the zone of its Canvas only when it mounts. */}
      <Canvas key={timeZone} ctx={zonedCtx} noAutoResizer>
        <DateTimeInput
          value={instantOfWallClock(dateTime, timeZone)}
          onChange={(next) => onChange(wallClockOfInstant(next, timeZone))}
          disabled={disabled}
          timezoneSelect="whenDifferent"
        />
      </Canvas>
    </div>
  );
};
