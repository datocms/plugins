import type { RenderManualFieldExtensionConfigScreenCtx } from 'datocms-plugin-sdk';
import Callout from 'datocms-react-ui/Callout';
import Canvas from 'datocms-react-ui/Canvas';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import RadioGroupInput, {
  type RadioGroupOption,
} from 'datocms-react-ui/RadioGroupInput';
import { useEffect, useRef, useState } from 'react';
import {
  isAssetType,
  isCardinality,
  isRecord,
  normalizeFieldParameters,
} from '../lib/parameters';
import {
  ASSET_TYPES,
  type BynderAssetType,
  type BynderFieldParametersV1,
  type Cardinality,
} from '../types';

type Props = {
  ctx: RenderManualFieldExtensionConfigScreenCtx;
};

/** What editors pick: every type, or one */
type Scope = 'any' | BynderAssetType;

const SCOPE_OPTIONS: readonly RadioGroupOption<Scope>[] = [
  { value: 'any', label: 'Any asset' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Videos' },
  { value: 'document', label: 'Documents' },
  { value: 'audio', label: 'Audio' },
];

const CARDINALITY_OPTIONS: readonly RadioGroupOption<Cardinality>[] = [
  { value: 'single', label: 'One' },
  { value: 'multiple', label: 'Multiple' },
];

function isScope(value: unknown): value is Scope {
  return value === 'any' || isAssetType(value);
}

/**
 * The option that stands for a list of types, or null for a list that the
 * options can't say (some types, but not one and not all)
 */
function scopeOf(types: readonly BynderAssetType[]): Scope | null {
  if (types.length === ASSET_TYPES.length) return 'any';
  return types.length === 1 ? types[0] : null;
}

function errorMessage(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function isEmptyParameterPayload(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0)
  );
}

export default function FieldConfigScreen({ ctx }: Props) {
  const [parameters, setLocalParameters] = useState<BynderFieldParametersV1>(
    () => normalizeFieldParameters(ctx.parameters),
  );
  const lastParametersSignatureRef = useRef<string | null>(null);
  const isJsonField = ctx.pendingField.attributes.field_type === 'json';
  // A stored value that this version doesn't understand shows no option as
  // chosen, as the host's error under the group says (see main.tsx). A new
  // field gets the defaults.
  const stored = isRecord(ctx.parameters) ? ctx.parameters : {};
  const isNew = isEmptyParameterPayload(ctx.parameters);
  const cardinalityKnown =
    isNew ||
    (stored.paramsVersion === '1' && isCardinality(stored.cardinality));
  const scopeKnown = isNew || Array.isArray(stored.assetTypes);

  useEffect(() => {
    const signature = JSON.stringify(ctx.parameters);
    if (lastParametersSignatureRef.current === signature) return;

    lastParametersSignatureRef.current = signature;
    const normalized = normalizeFieldParameters(ctx.parameters);
    setLocalParameters(normalized);

    // A new field starts with empty parameters: write the defaults once, so
    // the field validates without a change
    if (isJsonField && isEmptyParameterPayload(ctx.parameters)) {
      void ctx.setParameters(normalized);
    }
  }, [ctx.parameters, ctx.setParameters, isJsonField]);

  function updateParameters(
    patch: Partial<Pick<BynderFieldParametersV1, 'cardinality' | 'assetTypes'>>,
  ) {
    if (!isJsonField) return;

    // Always the complete payload, so unsupported settings get replaced whole
    const nextParameters: BynderFieldParametersV1 = {
      ...parameters,
      ...patch,
      paramsVersion: '1',
    };

    setLocalParameters(nextParameters);
    void ctx.setParameters(nextParameters);
  }

  if (!isJsonField) {
    return (
      <Canvas ctx={ctx}>
        <Callout tone="warning">
          The Bynder editor works on JSON fields only.
        </Callout>
      </Canvas>
    );
  }

  return (
    <Canvas ctx={ctx}>
      <FieldWrapper
        label="Editors pick"
        error={errorMessage(ctx.errors.assetTypes)}
      >
        <RadioGroupInput
          options={SCOPE_OPTIONS}
          value={scopeKnown ? scopeOf(parameters.assetTypes) : null}
          onChange={(scope) => {
            if (!isScope(scope)) return;
            updateParameters({
              assetTypes: scope === 'any' ? [...ASSET_TYPES] : [scope],
            });
          }}
        />
      </FieldWrapper>
      <FieldWrapper
        label="How many"
        error={errorMessage(ctx.errors.cardinality)}
      >
        <RadioGroupInput
          options={CARDINALITY_OPTIONS}
          value={cardinalityKnown ? parameters.cardinality : null}
          onChange={(cardinality) => {
            if (isCardinality(cardinality)) updateParameters({ cardinality });
          }}
        />
      </FieldWrapper>
    </Canvas>
  );
}
