import 'datocms-react-ui/styles.css';
import '../frame.css';
import type { RenderManualFieldExtensionConfigScreenCtx } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import StringInput from 'datocms-react-ui/StringInput';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import { useEffect } from 'react';
import { type FieldParameters, readFieldParameters } from '../lib/parameters';
import { isNonLatinAllowed, isNonLatinLocale } from '../lib/slugFormat';

type Props = {
  ctx: RenderManualFieldExtensionConfigScreenCtx;
};

/**
 * The CMS clears the settings when a field changes editor. Takes the URL
 * prefix and the placeholder back from the saved field, if it used the
 * built-in slug editor.
 */
const useBuiltInParameters = (
  ctx: RenderManualFieldExtensionConfigScreenCtx,
) => {
  const fieldId = ctx.pendingField.id;
  const isUnset = Object.keys(ctx.parameters).length === 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, when the editor is picked
  useEffect(() => {
    if (!isUnset || !fieldId) {
      return;
    }

    ctx.loadItemTypeFields(ctx.itemType.id).then((fields) => {
      const appearance = fields.find(({ id }) => id === fieldId)?.attributes
        .appearance;

      if (appearance?.editor === 'slug') {
        ctx.setParameters(readFieldParameters(appearance.parameters));
      }
    });
  }, []);
};

/** Settings of one slug field, in its Presentation tab. */
export default function FieldConfig({ ctx }: Props) {
  useBuiltInParameters(ctx);
  const parameters = readFieldParameters(ctx.parameters);
  const hasNonLatinLocale = ctx.site.attributes.locales.some(isNonLatinLocale);
  const isAllowed = isNonLatinAllowed(ctx.pendingField.attributes.validators);
  const update = (changes: Partial<FieldParameters>) =>
    ctx.setParameters({ ...parameters, ...changes });

  return (
    <Canvas ctx={ctx}>
      <FieldWrapper
        label="URL prefix"
        hint="Shown before the slug, for example https://example.com/blog/"
      >
        <StringInput
          value={parameters.url_prefix}
          onChange={(url_prefix) => update({ url_prefix })}
          placeholder="https://example.com/"
        />
      </FieldWrapper>
      <FieldWrapper label="Placeholder">
        <StringInput
          value={parameters.placeholder}
          onChange={(placeholder) => update({ placeholder })}
        />
      </FieldWrapper>
      {hasNonLatinLocale && (
        <FieldWrapper
          hint={
            isAllowed
              ? 'Russian “Привет мир” becomes “привет-мир”, not “privet-mir”. Languages in the Latin alphabet don’t change.'
              : 'To use this, go to Validations and turn off “Match a specific pattern”, or choose a custom format that accepts other scripts.'
          }
        >
          <SwitchInput
            label="Keep the original script"
            value={isAllowed && parameters.shouldKeepNonLatin}
            onChange={(shouldKeepNonLatin) =>
              update({ shouldKeepNonLatin: Boolean(shouldKeepNonLatin) })
            }
            disabled={!isAllowed}
          />
        </FieldWrapper>
      )}
    </Canvas>
  );
}
