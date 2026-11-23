import { useCtx } from 'datocms-react-ui/Canvas';
import ColorInput, { type ColorValue } from 'datocms-react-ui/ColorInput';
import { useMemo } from 'react';
import { defaultStarsColor } from '../utils/globalParams';

type StarsColorInputProps = {
  value: string | null;
  onChange: (value: string) => void;
};

const PALETTE = [
  '#E91E63',
  '#9C27B0',
  '#673AB7',
  '#3F51B5',
  '#2196F3',
  '#03A9F4',
  '#00BCD4',
  '#009688',
  '#4CAF50',
  '#8BC34A',
  '#CDDC39',
  defaultStarsColor,
  '#FF9800',
  '#FF5722',
  '#795548',
  '#607D8B',
  '#969696',
];

const toHexPair = (channel: number) =>
  channel.toString(16).padStart(2, '0').toUpperCase();

/**
 * The color of a CSS color text, or null when the text is not a color. The
 * settings store CSS colors, and older ones can hold any of them ("gold",
 * "rgb(…)"), while the input reads only its channels: the canvas resolves
 * every CSS color to its channels.
 */
export function cssColorToRgba(value: string | null): ColorValue {
  if (!value) {
    return null;
  }

  const context = document.createElement('canvas').getContext('2d');
  if (!context) {
    return null;
  }

  // A text that is not a color leaves the fill style as it was, so two
  // different starting styles tell an invalid text apart
  context.fillStyle = '#000000';
  context.fillStyle = value;
  const first = context.fillStyle;
  context.fillStyle = '#FFFFFF';
  context.fillStyle = value;
  if (context.fillStyle !== first) {
    return null;
  }

  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return { red, green, blue, alpha };
}

/** The hex text of a color, opaque as the stars are */
export function rgbaToHex({ red, green, blue }: NonNullable<ColorValue>) {
  return `#${toHexPair(red)}${toHexPair(green)}${toHexPair(blue)}`;
}

/**
 * The stars color: react-ui's color input on the CSS color text that the
 * settings store. A new pick stores a hex text. The presets put the project's
 * own colors first.
 */
export default function StarsColorInput({
  value,
  onChange,
}: StarsColorInputProps) {
  const { accentColor, primaryColor } = useCtx().theme;

  const presetColors = useMemo(() => {
    const projectColors = [accentColor, primaryColor].flatMap((color) => {
      const rgba = cssColorToRgba(color);
      return rgba ? [rgbaToHex(rgba)] : [];
    });
    // The accent and primary colors of a project can be the same
    return [...new Set([...projectColors, ...PALETTE])];
  }, [accentColor, primaryColor]);

  const color = useMemo(() => cssColorToRgba(value), [value]);

  return (
    <ColorInput
      value={color}
      clearable={false}
      presetColors={presetColors}
      onChange={(next) => {
        if (next) {
          onChange(rgbaToHex(next));
        }
      }}
    />
  );
}
