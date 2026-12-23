export const DEFAULT_MODEL = 'gpt-5.6-terra';

export const AGENT_PROVIDERS = [
  'openai',
  'anthropic',
  'anthropic-compatible',
] as const;

export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export const REASONING_EFFORTS = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const ANTHROPIC_REASONING_EFFORTS = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type AnthropicReasoningEffort =
  (typeof ANTHROPIC_REASONING_EFFORTS)[number];

export const ENDPOINT_AUTH_HEADERS = ['bearer', 'x-api-key'] as const;

/** `bearer` sends `Authorization: Bearer <key>`. */
export type EndpointAuthHeader = (typeof ENDPOINT_AUTH_HEADERS)[number];

/** What the connection test found that a custom endpoint accepts. */
export type EndpointCapabilities = {
  maxOutputTokens: number;
  /** Adaptive thinking and an effort level. */
  reasoning: boolean;
  promptCaching: boolean;
};

export type AgentConfig = {
  provider: AgentProvider;
  openAiApiKey: string;
  /**
   * The OpenAI model field keeps its legacy name so previously saved
   * configuration, and older plugin builds, continue to read the same value.
   */
  model: string;
  reasoningEffort: ReasoningEffort;
  openAiFastMode: boolean;
  anthropicApiKey: string;
  anthropicModel: string;
  /**
   * Maximum output-token capability reported by Anthropic for the selected
   * model. Older saved configurations omit it and safely use the runtime
   * fallback until an administrator next saves discovered model metadata.
   */
  anthropicModelMaxOutputTokens: number | null;
  anthropicReasoningEffort: AnthropicReasoningEffort;
  anthropicFastMode: boolean;
  /** The custom endpoint has its own key: no other key is ever sent to it. */
  customEndpointUrl: string;
  customEndpointApiKey: string;
  customEndpointAuthHeader: EndpointAuthHeader;
  customEndpointUseCorsProxy: boolean;
  customEndpointModel: string;
  /** `null` until these exact connection settings pass the connection test. */
  customEndpointCapabilities: EndpointCapabilities | null;
  additionalInstructions: string;
  readOnly: boolean;
  enableRecordSidebar: boolean;
  /**
   * Collaborator roles allowed to use Dato Agent. Project owners are always
   * allowed separately. `null` means this setting has not been configured yet.
   */
  allowedRoleIds: string[] | null;
};

export const DEFAULT_CONFIG: AgentConfig = {
  provider: 'openai',
  openAiApiKey: '',
  model: DEFAULT_MODEL,
  reasoningEffort: 'medium',
  openAiFastMode: false,
  anthropicApiKey: '',
  anthropicModel: '',
  anthropicModelMaxOutputTokens: null,
  anthropicReasoningEffort: 'high',
  anthropicFastMode: false,
  customEndpointUrl: '',
  customEndpointApiKey: '',
  customEndpointAuthHeader: 'bearer',
  customEndpointUseCorsProxy: false,
  customEndpointModel: '',
  customEndpointCapabilities: null,
  additionalInstructions: '',
  readOnly: false,
  enableRecordSidebar: true,
  allowedRoleIds: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function positiveSafeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function normalizeRoleIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  return [
    ...new Set(
      value
        .map((entry) => trimmedString(entry))
        .filter((entry) => entry.length > 0),
    ),
  ].sort((left, right) => left.localeCompare(right));
}

function normalizeProvider(value: unknown): AgentProvider {
  const candidate = trimmedString(value).toLowerCase();

  if (candidate === 'anthropic' || candidate === 'claude') {
    return 'anthropic';
  }
  if (candidate === 'anthropic-compatible') {
    return 'anthropic-compatible';
  }
  if (candidate === 'openai' || candidate === 'chatgpt') {
    return 'openai';
  }

  return DEFAULT_CONFIG.provider;
}

function normalizeEndpointCapabilities(
  value: unknown,
): EndpointCapabilities | null {
  if (!isRecord(value)) {
    return null;
  }
  const maxOutputTokens = positiveSafeInteger(value.maxOutputTokens);
  return maxOutputTokens === null
    ? null
    : {
        maxOutputTokens,
        reasoning: value.reasoning === true,
        promptCaching: value.promptCaching === true,
      };
}

export function normalizeConfig(parameters: unknown): AgentConfig {
  const source = isRecord(parameters) ? parameters : {};
  const provider = normalizeProvider(source.provider);
  const openAiApiKey = trimmedString(source.openAiApiKey);
  const model = trimmedString(source.model) || DEFAULT_CONFIG.model;
  const reasoningEffort =
    REASONING_EFFORTS.find((effort) => effort === source.reasoningEffort) ??
    DEFAULT_CONFIG.reasoningEffort;
  const openAiFastMode =
    typeof source.openAiFastMode === 'boolean'
      ? source.openAiFastMode
      : DEFAULT_CONFIG.openAiFastMode;
  const anthropicApiKey = trimmedString(source.anthropicApiKey);
  const anthropicModel = trimmedString(source.anthropicModel);
  const anthropicModelMaxOutputTokens = positiveSafeInteger(
    source.anthropicModelMaxOutputTokens,
  );
  const anthropicReasoningEffort =
    ANTHROPIC_REASONING_EFFORTS.find(
      (effort) => effort === source.anthropicReasoningEffort,
    ) ?? DEFAULT_CONFIG.anthropicReasoningEffort;
  const anthropicFastMode =
    typeof source.anthropicFastMode === 'boolean'
      ? source.anthropicFastMode
      : DEFAULT_CONFIG.anthropicFastMode;
  const additionalInstructions =
    typeof source.additionalInstructions === 'string'
      ? source.additionalInstructions
      : DEFAULT_CONFIG.additionalInstructions;
  const readOnly =
    typeof source.readOnly === 'boolean'
      ? source.readOnly
      : DEFAULT_CONFIG.readOnly;
  const enableRecordSidebar =
    typeof source.enableRecordSidebar === 'boolean'
      ? source.enableRecordSidebar
      : DEFAULT_CONFIG.enableRecordSidebar;
  const allowedRoleIds = normalizeRoleIds(source.allowedRoleIds);

  return {
    provider,
    openAiApiKey,
    model,
    reasoningEffort,
    openAiFastMode,
    anthropicApiKey,
    anthropicModel,
    anthropicModelMaxOutputTokens,
    anthropicReasoningEffort,
    anthropicFastMode,
    customEndpointUrl: trimmedString(source.customEndpointUrl),
    customEndpointApiKey: trimmedString(source.customEndpointApiKey),
    customEndpointAuthHeader:
      ENDPOINT_AUTH_HEADERS.find(
        (header) => header === source.customEndpointAuthHeader,
      ) ?? DEFAULT_CONFIG.customEndpointAuthHeader,
    customEndpointUseCorsProxy: source.customEndpointUseCorsProxy === true,
    customEndpointModel: trimmedString(source.customEndpointModel),
    customEndpointCapabilities: normalizeEndpointCapabilities(
      source.customEndpointCapabilities,
    ),
    additionalInstructions,
    readOnly,
    enableRecordSidebar,
    allowedRoleIds,
  };
}

export function providerLabel(provider: AgentProvider): string {
  switch (provider) {
    case 'openai':
      return 'OpenAI (ChatGPT)';
    case 'anthropic':
      return 'Anthropic (Claude)';
    case 'anthropic-compatible':
      return 'Custom endpoint';
  }
}

export function activeApiKey(config: AgentConfig): string {
  switch (config.provider) {
    case 'openai':
      return config.openAiApiKey;
    case 'anthropic':
      return config.anthropicApiKey;
    case 'anthropic-compatible':
      return config.customEndpointApiKey;
  }
}

export function activeModel(config: AgentConfig): string {
  switch (config.provider) {
    case 'openai':
      return config.model;
    case 'anthropic':
      return config.anthropicModel;
    case 'anthropic-compatible':
      return config.customEndpointModel;
  }
}

export function activeModelMaxOutputTokens(
  config: AgentConfig,
): number | undefined {
  switch (config.provider) {
    case 'openai':
      return undefined;
    case 'anthropic':
      return config.anthropicModelMaxOutputTokens ?? undefined;
    case 'anthropic-compatible':
      return config.customEndpointCapabilities?.maxOutputTokens;
  }
}

export function activeReasoningEffort(config: AgentConfig): ReasoningEffort {
  switch (config.provider) {
    case 'openai':
      return config.reasoningEffort;
    case 'anthropic':
      return config.anthropicReasoningEffort;
    case 'anthropic-compatible':
      return 'high';
  }
}

export function activeFastMode(config: AgentConfig): boolean {
  switch (config.provider) {
    case 'openai':
      return config.openAiFastMode;
    case 'anthropic':
      return config.anthropicFastMode;
    case 'anthropic-compatible':
      return false;
  }
}

/** The tested custom endpoint, or undefined for any other provider. */
export function customEndpoint(config: AgentConfig) {
  return config.provider === 'anthropic-compatible' &&
    config.customEndpointCapabilities
    ? {
        baseUrl: config.customEndpointUrl,
        authHeader: config.customEndpointAuthHeader,
        useCorsProxy: config.customEndpointUseCorsProxy,
        capabilities: config.customEndpointCapabilities,
      }
    : undefined;
}

/** Changes the custom endpoint, which must then pass the test again. */
export function withCustomEndpoint(
  config: AgentConfig,
  changes: Partial<
    Pick<
      AgentConfig,
      | 'customEndpointUrl'
      | 'customEndpointApiKey'
      | 'customEndpointAuthHeader'
      | 'customEndpointUseCorsProxy'
      | 'customEndpointModel'
    >
  >,
): AgentConfig {
  return { ...config, ...changes, customEndpointCapabilities: null };
}

export function withActiveApiKey(
  config: AgentConfig,
  apiKey: string,
): AgentConfig {
  switch (config.provider) {
    case 'openai':
      return { ...config, openAiApiKey: apiKey };
    case 'anthropic':
      return { ...config, anthropicApiKey: apiKey };
    case 'anthropic-compatible':
      return withCustomEndpoint(config, { customEndpointApiKey: apiKey });
  }
}

export function withActiveModel(
  config: AgentConfig,
  model: string,
  maxOutputTokens?: number,
): AgentConfig {
  switch (config.provider) {
    case 'openai':
      return { ...config, model };
    case 'anthropic':
      return {
        ...config,
        anthropicModel: model,
        anthropicModelMaxOutputTokens: positiveSafeInteger(maxOutputTokens),
      };
    case 'anthropic-compatible':
      return withCustomEndpoint(config, { customEndpointModel: model });
  }
}

export function withActiveReasoningEffort(
  config: AgentConfig,
  effort: ReasoningEffort,
): AgentConfig {
  switch (config.provider) {
    case 'openai':
      return { ...config, reasoningEffort: effort };
    case 'anthropic':
      if (effort === 'none') {
        return config;
      }
      return { ...config, anthropicReasoningEffort: effort };
    case 'anthropic-compatible':
      return config;
  }
}

export function withActiveFastMode(
  config: AgentConfig,
  fastMode: boolean,
): AgentConfig {
  switch (config.provider) {
    case 'openai':
      return { ...config, openAiFastMode: fastMode };
    case 'anthropic':
      return { ...config, anthropicFastMode: fastMode };
    case 'anthropic-compatible':
      return config;
  }
}

export function serializeConfig(
  previousParameters: unknown,
  next: AgentConfig,
): Record<string, unknown> {
  const previous = isRecord(previousParameters) ? previousParameters : {};
  const currentParameters = { ...previous };
  delete currentParameters.defaultSidebarWidth;

  return {
    ...currentParameters,
    ...normalizeConfig(next),
  };
}

/**
 * The configuration as it may appear in copied diagnostics: an explicit allowlist of non-secret
 * settings. API keys are reported only as present or missing, so a new secret field never leaks
 * by default.
 */
export function diagnosticConfiguration(config: AgentConfig) {
  return {
    provider: config.provider,
    model: config.model,
    reasoningEffort: config.reasoningEffort,
    openAiFastMode: config.openAiFastMode,
    anthropicModel: config.anthropicModel,
    anthropicModelMaxOutputTokens: config.anthropicModelMaxOutputTokens,
    anthropicReasoningEffort: config.anthropicReasoningEffort,
    anthropicFastMode: config.anthropicFastMode,
    customEndpointUrl: config.customEndpointUrl,
    customEndpointAuthHeader: config.customEndpointAuthHeader,
    customEndpointUseCorsProxy: config.customEndpointUseCorsProxy,
    customEndpointModel: config.customEndpointModel,
    customEndpointCapabilities: config.customEndpointCapabilities,
    additionalInstructions: config.additionalInstructions,
    readOnly: config.readOnly,
    enableRecordSidebar: config.enableRecordSidebar,
    allowedRoleIds: config.allowedRoleIds,
    hasOpenAiApiKey: config.openAiApiKey.trim() !== '',
    hasAnthropicApiKey: config.anthropicApiKey.trim() !== '',
    hasCustomEndpointApiKey: config.customEndpointApiKey.trim() !== '',
  };
}
