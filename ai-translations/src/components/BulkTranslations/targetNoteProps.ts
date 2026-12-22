import type { DeepLTargetNote } from '../../utils/translation/DeepLMap';

/**
 * The `FieldWrapper` props that show a DeepL note under the target locales:
 * a warning takes the place of the hint, a plain note joins it.
 *
 * @param note - What DeepL does with the target locales, if anything.
 * @param hint - The field's own hint.
 * @returns The `hint` or `status` of the field.
 */
export const targetNoteProps = (
  note: DeepLTargetNote | undefined,
  hint?: string,
) =>
  note?.isWarning
    ? { hint, status: { tone: 'warning' as const, message: note.message } }
    : { hint: [note?.message, hint].filter(Boolean).join(' ') || undefined };
