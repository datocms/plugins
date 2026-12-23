import { describe, expect, it } from 'vitest';
import { PICKER_MODAL_HEIGHT } from '../src/constants';
import { pickerHeightFor, readPickerHeight } from '../src/lib/pickerHeight';

describe('pickerHeightFor', () => {
  it('opens at full height in a tall browser window', () => {
    expect(pickerHeightFor(1200)).toBe(PICKER_MODAL_HEIGHT);
  });

  it('leaves room for the browser and the modal in a short window', () => {
    expect(pickerHeightFor(897)).toBe(635);
  });

  it('never gets shorter than a row of assets needs', () => {
    expect(pickerHeightFor(600)).toBe(480);
  });

  it("keeps the full height when the window's height is not a real measure", () => {
    expect(pickerHeightFor(0)).toBe(PICKER_MODAL_HEIGHT);
    expect(pickerHeightFor(65)).toBe(PICKER_MODAL_HEIGHT);
    expect(pickerHeightFor(Number.NaN)).toBe(PICKER_MODAL_HEIGHT);
  });
});

describe('readPickerHeight', () => {
  it('reads the height the picker was opened at', () => {
    expect(readPickerHeight(635)).toBe(635);
  });

  it('keeps it within what the picker can be', () => {
    expect(readPickerHeight(20)).toBe(480);
    expect(readPickerHeight(5000)).toBe(PICKER_MODAL_HEIGHT);
  });

  it('falls back to the full height', () => {
    expect(readPickerHeight(undefined)).toBe(PICKER_MODAL_HEIGHT);
    expect(readPickerHeight('635')).toBe(PICKER_MODAL_HEIGHT);
  });
});
