import {
  GATEWAY_PROVIDERS,
  GATEWAYS,
  type GatewayProvider,
  isGatewayProvider,
} from './gateways';

export const DEFAULT_MODEL = 'gpt-5.6-terra';

export const AGENT_PROVIDERS = [
  'openai',
  'anthropic',
  ...GATEWAY_PROVIDERS,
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

/** The settings of one gateway: each has its own key, sent only to it. */
export type GatewaySettings = {
  apiKey: string;
  model: string;
  /** `null` until this key and model pass the connection test. */
  capabilities: EndpointCapabilities | null;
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
  gateways: Record<GatewayProvider, GatewaySettings>;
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

const EMPTY_GATEWAY: GatewaySettings = {
  apiKey: '',
  model: '',
  capabilities: null,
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
  gateways: { vercel: EMPTY_GATEWAY, openrouter: EMPTY_GATEWAY },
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
  if (candidate === 'anthropic-compatible' || isGatewayProvider(candidate)) {
    return candidate;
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

function normalizeGateway(
  gateways: unknown,
  provider: GatewayProvider,
): GatewaySettings {
  const source = isRecord(gateways) ? gateways[provider] : undefined;
  return isRecord(source)
    ? {
        apiKey: trimmedString(source.apiKey),
        model: trimmedString(source.model),
        capabilities: normalizeEndpointCapabilities(source.capabilities),
      }
    : EMPTY_GATEWAY;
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
    gateways: {
      vercel: normalizeGateway(source.gateways, 'vercel'),
      openrouter: normalizeGateway(source.gateways, 'openrouter'),
    },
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
    default:
      return GATEWAYS[provider].name;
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
    default:
      return config.gateways[config.provider].apiKey;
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
    default:
      return config.gateways[config.provider].model;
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
    default:
      return endpointCapabilities(config)?.maxOutputTokens;
  }
}

export function activeReasoningEffort(config: AgentConfig): ReasoningEffort {
  switch (config.provider) {
    case 'openai':
      return config.reasoningEffort;
    case 'anthropic':
      return config.anthropicReasoningEffort;
    default:
      return 'high';
  }
}

export function activeFastMode(config: AgentConfig): boolean {
  switch (config.provider) {
    case 'openai':
      return config.openAiFastMode;
    case 'anthropic':
      return config.anthropicFastMode;
    default:
      return false;
  }
}

/** Whether the provider is called as a Messages endpoint, after a test. */
export function usesEndpoint(
  provider: AgentProvider,
): provider is Exclude<AgentProvider, 'openai' | 'anthropic'> {
  return provider !== 'openai' && provider !== 'anthropic';
}

/** Where the active endpoint is and how to sign in, tested or not. */
export function endpointAddress(config: AgentConfig) {
  if (config.provider === 'anthropic-compatible') {
    return {
      baseUrl: config.customEndpointUrl,
      authHeader: config.customEndpointAuthHeader,
      useCorsProxy: config.customEndpointUseCorsProxy,
    };
  }
  return isGatewayProvider(config.provider)
    ? {
        baseUrl: GATEWAYS[config.provider].baseUrl,
        authHeader: 'bearer' as const,
        useCorsProxy: false,
      }
    : undefined;
}

/** What the test of the active endpoint found, or null before it passes. */
export function endpointCapabilities(
  config: AgentConfig,
): EndpointCapabilities | null {
  if (config.provider === 'anthropic-compatible') {
    return config.customEndpointCapabilities;
  }
  return isGatewayProvider(config.provider)
    ? config.gateways[config.provider].capabilities
    : null;
}

/** Keeps the result of the test of the active endpoint. */
export function withEndpointCapabilities(
  config: AgentConfig,
  capabilities: EndpointCapabilities | null,
): AgentConfig {
  if (config.provider === 'anthropic-compatible') {
    return { ...config, customEndpointCapabilities: capabilities };
  }
  if (!isGatewayProvider(config.provider)) {
    return config;
  }
  const gateway = { ...config.gateways[config.provider], capabilities };
  return {
    ...config,
    gateways: { ...config.gateways, [config.provider]: gateway },
  };
}

/** The tested endpoint, or undefined for OpenAI, Anthropic or no test yet. */
export function activeEndpoint(config: AgentConfig) {
  const address = endpointAddress(config);
  const capabilities = endpointCapabilities(config);
  return address && capabilities ? { ...address, capabilities } : undefined;
}

/** Changes a gateway, which must then pass the test again if it's different. */
export function withGateway(
  config: AgentConfig,
  provider: GatewayProvider,
  changes: Partial<Pick<GatewaySettings, 'apiKey' | 'model'>>,
): AgentConfig {
  const previous = config.gateways[provider];
  const gateway = { ...previous, ...changes, capabilities: null };
  if (gateway.apiKey === previous.apiKey && gateway.model === previous.model) {
    return config;
  }
  return { ...config, gateways: { ...config.gateways, [provider]: gateway } };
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
    default:
      return withGateway(config, config.provider, { apiKey });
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
    default:
      return withGateway(config, config.provider, { model });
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
    default:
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
    default:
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
    gateways: Object.fromEntries(
      GATEWAY_PROVIDERS.map((provider) => {
        const { apiKey, model, capabilities } = config.gateways[provider];
        return [
          provider,
          { model, capabilities, hasApiKey: apiKey.trim() !== '' },
        ];
      }),
    ),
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
