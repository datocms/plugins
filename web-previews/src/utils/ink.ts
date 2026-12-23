import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

// The empty spaces of a bar count from what shows, not from a box. A box is
// always a bit larger than its drawing: an icon leaves a part of its box
// empty on each side (a menu chevron leaves a fifth), and a letter starts a
// bit after the start of its own box. These hooks measure the difference,
// so a bar can take it off its paddings.

type Edges = { left: number; right: number };

let canvas: CanvasRenderingContext2D | null | undefined;

/**
 * The empty part of the boxes of the first and of the last letter of the
 * text of an element: the font tells where the drawing of a letter is in
 * its box
 */
function sideBearings(element: Element, text: string) {
  const letters = Array.from(text.trim());
  const first = letters[0];
  const last = letters[letters.length - 1];

  canvas ??= document.createElement('canvas').getContext('2d');

  if (!canvas || first === undefined || last === undefined) {
    return { start: 0, end: 0 };
  }

  const style = getComputedStyle(element);
  canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

  const firstMetrics = canvas.measureText(first);
  const lastMetrics = canvas.measureText(last);
  const start = -firstMetrics.actualBoundingBoxLeft;
  const end = lastMetrics.width - lastMetrics.actualBoundingBoxRight;

  return {
    start: Number.isFinite(start) ? start : 0,
    end: Number.isFinite(end) ? end : 0,
  };
}

/**
 * Where the drawing of an element starts and ends. For an icon it is the
 * box of its shapes, plus half the width of their stroke. For a text it is
 * the first and the last letter.
 */
function drawingOf(element: Element): Edges {
  const box = element.getBoundingClientRect();

  if (!(element instanceof SVGSVGElement)) {
    const { start, end } = sideBearings(element, element.textContent ?? '');
    return { left: box.left + start, right: box.right - end };
  }

  const view = element.viewBox.baseVal;
  const shapes = element.getBBox();

  if (view.width === 0 || shapes.width === 0) {
    return box;
  }

  const style = getComputedStyle(element);
  const stroke =
    style.stroke === 'none' ? 0 : Number.parseFloat(style.strokeWidth) || 0;
  const scale = box.width / view.width;

  return {
    left: box.left + (shapes.x - view.x - stroke / 2) * scale,
    right: box.left + (shapes.x + shapes.width - view.x + stroke / 2) * scale,
  };
}

/**
 * Changes when a font of the page finishes loading: the letters then have
 * another drawing, and a component that measured them measures again
 */
function useFontsLoaded(): number {
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const count = () => setLoads((current) => current + 1);
    document.fonts.addEventListener('loadingdone', count);
    return () => document.fonts.removeEventListener('loadingdone', count);
  }, []);

  return loads;
}

/**
 * Tells the cell of a button how far inside the button its drawing starts
 * and ends: the padding of the button, plus the empty part of the icon or
 * of the letter at that end. The cell reads the two distances as --ink-start
 * and --ink-end, and takes them off its own padding. So what shows is at
 * the same distance from the edges of the cell with any icon, and with or
 * without a label.
 *
 * The cell measures after every render, before the browser paints: a menu
 * changes the icon and the label of its button with the choice of the user.
 */
export function useButtonInk(cell: RefObject<HTMLElement | null>) {
  useFontsLoaded();

  useLayoutEffect(() => {
    const element = cell.current;
    const button = element?.querySelector('button');
    const first = button?.firstElementChild;
    const last = button?.lastElementChild;

    if (!element || !button || !first || !last) {
      return;
    }

    const box = button.getBoundingClientRect();
    const start = drawingOf(first).left - box.left;
    const end = box.right - drawingOf(last).right;

    element.style.setProperty('--ink-start', `${start.toFixed(3)}px`);
    element.style.setProperty('--ink-end', `${end.toFixed(3)}px`);
  });
}

/**
 * Makes the box of a text end where its letters do: the element gives back,
 * as negative margins, the empty part of its first and of its last letter.
 * The font is the font of the element that holds the text, the first child
 * when there is one.
 */
export function useTextInk(
  target: RefObject<HTMLElement | null>,
  text: string,
) {
  const fonts = useFontsLoaded();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a font that loads changes the letters
  useLayoutEffect(() => {
    const element = target.current;

    if (!element) {
      return;
    }

    const { start, end } = sideBearings(
      element.firstElementChild ?? element,
      text,
    );

    element.style.marginInline = `${(-start).toFixed(3)}px ${(-end).toFixed(3)}px`;
  }, [target, text, fonts]);
}
