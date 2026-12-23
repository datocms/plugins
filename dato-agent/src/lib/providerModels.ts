import {
  type AgentProvider,
  DEFAULT_MODEL,
  REASONING_EFFORTS,
  type ReasoningEffort,
} from './config';
import { isGatewayProvider, listGatewayModels } from './gateways';

const OPENAI_MODELS_ENDPOINT = 'https://api.openai.com/v1/models';
const ANTHROPIC_MODELS_ENDPOINT = 'https://api.anthropic.com/v1/models';
const ANTHROPIC_API_VERSION = '2023-06-01';
const MODEL_LIST_PAGE_SIZE = '1000';
const MAX_MODEL_LIST_PAGES = 50;

type FetchModels = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type ProviderModel = {
  id: string;
  label: string;
  /** Input context window, when the provider's model list reports it. */
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  reasoningEfforts: ReasoningEffort[];
  /** Listed first, apart from the others. */
  recommended?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function redactApiKey(message: string, apiKey: string): string {
  const normalizedKey = apiKey.trim();
  const withoutKnownKey = normalizedKey
    ? message.split(normalizedKey).join('[redacted]')
    : message;

  return withoutKnownKey.replace(
    /\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}\b/g,
    '[redacted]',
  );
}

function parseErrorMessage(
  payload: unknown,
  apiKey: string,
): string | undefined {
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return undefined;
  }

  return typeof payload.error.message === 'string'
    ? redactApiKey(payload.error.message, apiKey)
    : undefined;
}

async function readJsonResponse(
  response: Response,
  providerName: string,
): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(`${providerName} returned an unreadable model list.`);
  }
}

function openAiModelVersion(modelId: string) {
  const match = /^gpt-(\d+)(?:\.(\d+))?(?:-|$)/i.exec(modelId);
  return match
    ? { major: Number(match[1]), minor: Number(match[2] ?? 0) }
    : undefined;
}

/**
 * The model-list API returns IDs, not Responses/tool/reasoning capabilities.
 * Accept general-purpose GPT-5 and later models, including new generations and
 * snapshots, without pinning discovery to a release or a list of variants.
 * Specialized endpoints and chat/coding variants do not share this runtime's
 * reasoning and verbosity controls.
 */
export function isCompatibleOpenAiAgentModel(modelId: string): boolean {
  const version = openAiModelVersion(modelId);
  return (
    Boolean(version && version.major >= 5) &&
    !/(?:^|-)(?:chat|codex|audio|realtime|transcribe|tts|image|search|instruct|embedding|moderation)(?:-|$)/i.test(
      modelId,
    )
  );
}

function openAiReasoningEfforts(modelId: string): ReasoningEffort[] {
  const version = openAiModelVersion(modelId);
  if (!version) {
    return [];
  }

  // Known historical restrictions are independent of which IDs are available
  // to this API key. New general-purpose generations inherit the current set.
  if (/(?:^|-)pro(?:-|$)/i.test(modelId)) {
    return version.major === 5 && version.minor === 0
      ? ['high']
      : ['medium', 'high', 'xhigh'];
  }
  if (version.major === 5) {
    if (version.minor === 0) return ['low', 'medium', 'high'];
    if (version.minor === 1) return ['none', 'low', 'medium', 'high'];
    if (version.minor < 6) {
      return ['none', 'low', 'medium', 'high', 'xhigh'];
    }
  }

  return REASONING_EFFORTS.filter(
    (effort) => effort !== 'none' || !/(?:^|-)astra(?:-|$)/i.test(modelId),
  );
}

export function providerModelSupportsFastMode(
  provider: AgentProvider,
  modelId: string,
): boolean {
  const normalizedModelId = modelId.trim().toLowerCase();

  switch (provider) {
    case 'openai':
      return /^gpt-5\.6(?:-(?:sol|terra|luna))?(?:-\d{4}-\d{2}-\d{2})?$/.test(
        normalizedModelId,
      );
    case 'anthropic':
      return /^(?:claude-opus-5|claude-opus-4-8)(?:-\d{8}|-\d{4}-\d{2}-\d{2})?$/.test(
        normalizedModelId,
      );
    default:
      return false;
  }
}

function openAiModelPriority(modelId: string): number {
  if (modelId === 'gpt-5.6-terra') return 0;
  if (modelId === 'gpt-5.6-sol') return 1;
  if (modelId === 'gpt-5.6-luna') return 2;
  if (modelId === 'gpt-5.6') return 3;
  return 4;
}

function datedOpenAiModelParts(modelId: string): {
  familyPriority: number;
  date: string;
} {
  const match = modelId.match(
    /^gpt-5\.6(?:-(sol|terra|luna))?-(\d{4}-\d{2}-\d{2})$/,
  );
  const familyPriority =
    match?.[1] === 'terra'
      ? 0
      : match?.[1] === 'sol'
        ? 1
        : match?.[1] === 'luna'
          ? 2
          : 3;
  return { familyPriority, date: match?.[2] ?? '' };
}

function compareOpenAiModels(left: string, right: string): number {
  const leftPriority = openAiModelPriority(left);
  const rightPriority = openAiModelPriority(right);
  if (leftPriority !== rightPriority) {
    return leftPriority - rightPriority;
  }
  if (leftPriority < 4) {
    return left.localeCompare(right);
  }

  const leftDated = datedOpenAiModelParts(left);
  const rightDated = datedOpenAiModelParts(right);
  return (
    leftDated.familyPriority - rightDated.familyPriority ||
    rightDated.date.localeCompare(leftDated.date) ||
    left.localeCompare(right)
  );
}

function extractOpenAiModels(payload: unknown): ProviderModel[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error('OpenAI returned an invalid model list.');
  }

  const modelIds = payload.data.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) {
      return [];
    }

    return [entry.id.trim()];
  });

  return Array.from(new Set(modelIds))
    .filter(isCompatibleOpenAiAgentModel)
    .sort(compareOpenAiModels)
    .map((id) => ({
      id,
      label: id,
      reasoningEfforts: openAiReasoningEfforts(id),
    }));
}

export async function listOpenAiProviderModels(
  apiKey: string,
  signal?: AbortSignal,
  fetchModels: FetchModels = fetch,
): Promise<ProviderModel[]> {
  const normalizedKey = apiKey.trim();
  if (!normalizedKey) {
    throw new Error('Enter an OpenAI API key to load models.');
  }

  const response = await fetchModels(OPENAI_MODELS_ENDPOINT, {
    headers: {
      Authorization: `Bearer ${normalizedKey}`,
    },
    signal,
  });
  const payload = await readJsonResponse(response, 'OpenAI');

  if (!response.ok) {
    throw new Error(
      parseErrorMessage(payload, normalizedKey) ??
        `OpenAI model discovery failed with status ${response.status}.`,
    );
  }

  return extractOpenAiModels(payload);
}

function hasCapability(value: unknown): boolean {
  return isRecord(value) && value.supported === true;
}

function positiveSafeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function extractAnthropicModel(entry: unknown): ProviderModel | undefined {
  if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) {
    return undefined;
  }

  const id = entry.id.trim();
  const capabilities = isRecord(entry.capabilities)
    ? entry.capabilities
    : undefined;
  const effort =
    capabilities && isRecord(capabilities.effort)
      ? capabilities.effort
      : undefined;
  const thinking =
    capabilities && isRecord(capabilities.thinking)
      ? capabilities.thinking
      : undefined;
  const thinkingTypes =
    thinking && isRecord(thinking.types) ? thinking.types : undefined;

  if (
    !id.toLowerCase().startsWith('claude-') ||
    !effort ||
    effort.supported !== true ||
    !thinking ||
    thinking.supported !== true ||
    !thinkingTypes ||
    !hasCapability(thinkingTypes.adaptive)
  ) {
    return undefined;
  }

  const reasoningEfforts = (
    ['low', 'medium', 'high', 'xhigh', 'max'] as const
  ).filter((level) => hasCapability(effort[level]));
  if (reasoningEfforts.length === 0) {
    return undefined;
  }

  const displayName =
    typeof entry.display_name === 'string' ? entry.display_name.trim() : '';

  return {
    id,
    label: displayName || id,
    ...anthropicModelLimits(entry),
    reasoningEfforts: [...reasoningEfforts],
  };
}

/** Context and output limits, when the Models API reports them. */
function anthropicModelLimits(
  entry: Record<string, unknown>,
): Pick<ProviderModel, 'contextWindowTokens' | 'maxOutputTokens'> {
  const maxOutputTokens = positiveSafeInteger(entry.max_tokens);
  const contextWindowTokens = positiveSafeInteger(entry.max_input_tokens);
  return {
    ...(contextWindowTokens ? { contextWindowTokens } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
  };
}

function extractAnthropicModels(payload: unknown): ProviderModel[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error('Anthropic returned an invalid model list.');
  }

  return payload.data.flatMap((entry) => {
    const model = extractAnthropicModel(entry);
    return model ? [model] : [];
  });
}

function anthropicPaginationError(): Error {
  return new Error('Anthropic returned invalid model-list pagination data.');
}

async function loadAnthropicModelPages(
  apiKey: string,
  signal: AbortSignal | undefined,
  fetchModels: FetchModels,
  afterId?: string,
  page = 1,
): Promise<ProviderModel[]> {
  if (page > MAX_MODEL_LIST_PAGES) {
    throw anthropicPaginationError();
  }

  const url = new URL(ANTHROPIC_MODELS_ENDPOINT);
  url.searchParams.set('limit', MODEL_LIST_PAGE_SIZE);
  if (afterId) {
    url.searchParams.set('after_id', afterId);
  }

  const response = await fetchModels(url, {
    headers: {
      'anthropic-dangerous-direct-browser-access': 'true',
      'anthropic-version': ANTHROPIC_API_VERSION,
      'x-api-key': apiKey,
    },
    signal,
  });
  const payload = await readJsonResponse(response, 'Anthropic');

  if (!response.ok) {
    throw new Error(
      parseErrorMessage(payload, apiKey) ??
        `Anthropic model discovery failed with status ${response.status}.`,
    );
  }

  const models = extractAnthropicModels(payload);
  if (!isRecord(payload) || payload.has_more !== true) {
    return models;
  }

  const lastId = payload.last_id;
  if (typeof lastId !== 'string' || !lastId || lastId === afterId) {
    throw anthropicPaginationError();
  }

  return [
    ...models,
    ...(await loadAnthropicModelPages(
      apiKey,
      signal,
      fetchModels,
      lastId,
      page + 1,
    )),
  ];
}

function deduplicateModels(models: readonly ProviderModel[]): ProviderModel[] {
  const seen = new Set<string>();

  return models.filter((model) => {
    if (seen.has(model.id)) {
      return false;
    }
    seen.add(model.id);
    return true;
  });
}

function isBrowserNetworkError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /fetch|network|load failed|failed to fetch/i.test(error.message)
  );
}

export async function listAnthropicProviderModels(
  apiKey: string,
  signal?: AbortSignal,
  fetchModels: FetchModels = fetch,
): Promise<ProviderModel[]> {
  const normalizedKey = apiKey.trim();
  if (!normalizedKey) {
    throw new Error('Enter an Anthropic API key to load models.');
  }

  try {
    return deduplicateModels(
      await loadAnthropicModelPages(normalizedKey, signal, fetchModels),
    );
  } catch (error) {
    if (isBrowserNetworkError(error)) {
      throw new Error(
        'Anthropic could not be reached from this browser. Anthropic organizations using Zero Data Retention require a server-side provider proxy.',
      );
    }
    throw error;
  }
}

export async function listProviderModels(
  provider: AgentProvider,
  apiKey: string,
  signal?: AbortSignal,
  fetchModels: FetchModels = fetch,
): Promise<ProviderModel[]> {
  switch (provider) {
    case 'openai':
      return listOpenAiProviderModels(apiKey, signal, fetchModels);
    case 'anthropic':
      return listAnthropicProviderModels(apiKey, signal, fetchModels);
    case 'anthropic-compatible':
      // `/v1/models` is optional for gateways: the model ID is typed instead.
      return [];
    default:
      return listGatewayModels(provider, apiKey, signal, fetchModels);
  }
}

export function preferredProviderModel(
  provider: AgentProvider,
  models: readonly ProviderModel[],
): ProviderModel | undefined {
  if (provider === 'anthropic') {
    return (
      models.find((model) => model.id.toLowerCase().includes('sonnet')) ??
      models[0]
    );
  }

  if (isGatewayProvider(provider)) {
    // The others are too many and too different to pick one for the admin
    return models.find((model) => model.recommended);
  }

  return models.find((model) => model.id === DEFAULT_MODEL) ?? models[0];
}

/** Compact token count for labels: 1000000 → "1M", 128000 → "128K". */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 100_000 === 0)
    return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}K`;
  return tokens.toLocaleString('en');
}

/** Model selector label with the limits developers rarely know offhand. */
export function providerModelOptionLabel(model: ProviderModel): string {
  const limits = [
    model.contextWindowTokens
      ? `${formatTokenCount(model.contextWindowTokens)} context`
      : undefined,
    model.maxOutputTokens
      ? `${formatTokenCount(model.maxOutputTokens)} output`
      : undefined,
  ].filter(Boolean);
  return limits.length > 0
    ? `${model.label} · ${limits.join(' · ')}`
    : model.label;
}
