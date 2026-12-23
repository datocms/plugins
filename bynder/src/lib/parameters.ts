import {
  ASSET_TYPES,
  type BynderAssetType,
  type BynderConnection,
  type BynderFieldParametersV1,
  type BynderPluginParametersV1,
  type Cardinality,
  type PublishCheck,
} from '../types';

export const DEFAULT_PUBLISH_CHECK: PublishCheck = 'confirm';

export const DEFAULT_FIELD_PARAMETERS: BynderFieldParametersV1 = {
  paramsVersion: '1',
  cardinality: 'single',
  assetTypes: [...ASSET_TYPES],
};

export type ConnectionErrors = Partial<Record<'portalUrl' | 'token', string>>;

export type ConnectionValidationResult = {
  valid: boolean;
  errors: ConnectionErrors;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parsePortalUrl(value: string): URL | null {
  const text = value.trim();
  if (text.length === 0) return null;
  try {
    // "example.bynder.com" is how people write a portal: https is implied
    return new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    );
  } catch {
    return null;
  }
}

/**
 * The origin of the portal. An address pasted from the browser, with a path
 * or without `https://`, becomes the origin; what isn't an address stays as
 * typed, for the validation to refuse.
 */
export function normalizePortalUrl(value: unknown): string {
  const text = normalizedString(value);
  const url = parsePortalUrl(text);
  if (!url || url.username || url.password) return text;
  return url.origin;
}

/** Returns an actionable validation message, or null when the URL is usable. */
export function validatePortalUrl(value: string): string | null {
  const text = value.trim();
  if (text.length === 0) {
    return 'Enter the address of your Bynder portal.';
  }

  const url = parsePortalUrl(text);
  if (!url?.hostname.includes('.')) {
    return 'Enter a full address, such as https://example.bynder.com.';
  }

  if (url.username.length > 0 || url.password.length > 0) {
    return 'Remove the user name and password from the address.';
  }

  if (url.protocol !== 'https:') {
    return 'The address must start with https://.';
  }

  return null;
}

export function isPublishCheck(value: unknown): value is PublishCheck {
  return value === 'confirm' || value === 'block' || value === 'off';
}

export function normalizePluginParameters(
  value: unknown,
): BynderPluginParametersV1 {
  const raw = isRecord(value) ? value : {};
  return {
    paramsVersion: '1',
    portalUrl: normalizePortalUrl(raw.portalUrl),
    token: normalizedString(raw.token),
    publishCheck: isPublishCheck(raw.publishCheck)
      ? raw.publishCheck
      : DEFAULT_PUBLISH_CHECK,
  };
}

export function validateConnection(
  connection: BynderConnection,
): ConnectionValidationResult {
  const errors: ConnectionErrors = {};
  const portalError = validatePortalUrl(connection.portalUrl);
  if (portalError) {
    errors.portalUrl = portalError;
  }

  if (connection.token.trim().length === 0) {
    errors.token = 'Enter the API token.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function isConnectionComplete(connection: BynderConnection): boolean {
  return validateConnection(connection).valid;
}

export function resolveConnection(parametersValue: unknown): BynderConnection {
  const { portalUrl, token } = normalizePluginParameters(parametersValue);
  return { portalUrl, token };
}

export function isAssetType(value: unknown): value is BynderAssetType {
  return ASSET_TYPES.includes(value as BynderAssetType);
}

export function isCardinality(value: unknown): value is Cardinality {
  return value === 'single' || value === 'multiple';
}

/** The chosen types, without repeats, in the order the plugin lists them */
export function normalizeAssetTypes(value: unknown): BynderAssetType[] {
  if (!Array.isArray(value)) return [...ASSET_TYPES];
  const chosen = ASSET_TYPES.filter((type) => value.includes(type));
  return chosen.length > 0 ? chosen : [...ASSET_TYPES];
}

export function normalizeFieldParameters(
  value: unknown,
): BynderFieldParametersV1 {
  if (!isRecord(value)) {
    return { ...DEFAULT_FIELD_PARAMETERS };
  }

  return {
    paramsVersion: '1',
    cardinality: isCardinality(value.cardinality)
      ? value.cardinality
      : DEFAULT_FIELD_PARAMETERS.cardinality,
    assetTypes: normalizeAssetTypes(value.assetTypes),
  };
}

/** The settings of a field are ones this version of the plugin wrote */
export function validFieldParameters(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.paramsVersion === '1' &&
    isCardinality(value.cardinality) &&
    Array.isArray(value.assetTypes) &&
    value.assetTypes.length > 0 &&
    value.assetTypes.every(isAssetType)
  );
}

/**
 * The errors of a field's settings, by the key of the setting. The host shows
 * them under the settings and refuses to save the field while there are any.
 */
export function fieldParameterErrors(value: unknown): Record<string, string> {
  const raw = isRecord(value) ? value : {};
  const errors: Record<string, string> = {};

  if (raw.paramsVersion !== '1' || !isCardinality(raw.cardinality)) {
    errors.cardinality = 'Choose how many assets editors pick.';
  }

  if (
    !Array.isArray(raw.assetTypes) ||
    raw.assetTypes.length === 0 ||
    !raw.assetTypes.every(isAssetType)
  ) {
    errors.assetTypes = 'Choose at least one type of asset.';
  }

  return errors;
}
