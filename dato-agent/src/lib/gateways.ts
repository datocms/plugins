import { formatTokenCount } from './formatTokenCount';

/** Gateways with one key for many models, called as Messages endpoints. */
export const GATEWAY_PROVIDERS = ['vercel', 'openrouter'] as const;

export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

type Gateway = {
  name: string;
  /** `/v1/messages` is appended to it. */
  baseUrl: string;
  /** Public: the API key is never sent to it. */
  modelsUrl: string;
  /** Answers a refused key with CORS headers, where `/v1/messages` doesn't. */
  creditsUrl?: string;
  apiKeyPlaceholder: string;
  apiKeyDocs: { label: string; to: string };
  /** The recommended models by this gateway's IDs, the default one first. */
  recommendedModels: readonly string[];
};

const RECOMMENDED_MODELS = [
  'anthropic/claude-sonnet-5.6',
  'anthropic/claude-opus-5.6',
  'anthropic/claude-haiku-5.5',
  'openai/gpt-6.2-sol',
  'openai/gpt-6.1-terra',
  'google/gemini-4-argon',
];

export const GATEWAYS: Record<GatewayProvider, Gateway> = {
  vercel: {
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh',
    modelsUrl: 'https://ai-gateway.vercel.sh/v1/models',
    creditsUrl: 'https://ai-gateway.vercel.sh/v1/credits',
    apiKeyPlaceholder: 'vck_…',
    apiKeyDocs: {
      label: 'Get an AI Gateway API key',
      to: 'https://vercel.com/docs/ai-gateway/authentication-and-byok/api-keys',
    },
    recommendedModels: [...RECOMMENDED_MODELS, 'spacexai/grok-4.7'],
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    apiKeyPlaceholder: 'sk-or-…',
    apiKeyDocs: {
      label: 'Get an OpenRouter API key',
      to: 'https://openrouter.ai/settings/keys',
    },
    recommendedModels: [...RECOMMENDED_MODELS, 'x-ai/grok-4.7'],
  },
};

export function isGatewayProvider(
  provider: string,
): provider is GatewayProvider {
  return GATEWAY_PROVIDERS.some((candidate) => candidate === provider);
}

export type GatewayModel = {
  id: string;
  /** Its name with the context and output limits. */
  label: string;
  recommended: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const includes = (list: unknown, value: string): boolean =>
  Array.isArray(list) && list.includes(value);

/** Whether the agent can work with a model: it must call tools, live. */
function isAgentModel(
  provider: GatewayProvider,
  entry: Record<string, unknown>,
  id: string,
): boolean {
  switch (provider) {
    case 'vercel':
      return (
        entry.type === 'language' &&
        includes(entry.tags, 'tool-use') &&
        !id.endsWith('-batch')
      );
    case 'openrouter':
      return (
        includes(entry.supported_parameters, 'tools') && !id.endsWith(':batch')
      );
  }
}

function modelLabel(
  provider: GatewayProvider,
  entry: Record<string, unknown>,
  id: string,
): string {
  const name =
    typeof entry.name === 'string' && entry.name.trim()
      ? entry.name.trim()
      : id;
  const topProvider = isRecord(entry.top_provider) ? entry.top_provider : {};
  const [context, output] =
    provider === 'vercel'
      ? [entry.context_window, entry.max_tokens]
      : [entry.context_length, topProvider.max_completion_tokens];
  const limit = (value: unknown, kind: string) =>
    typeof value === 'number' && value > 0
      ? [`${formatTokenCount(value)} ${kind}`]
      : [];
  return [name, ...limit(context, 'context'), ...limit(output, 'output')].join(
    ' · ',
  );
}

/**
 * Loads the models of a gateway that the agent can work with, the recommended
 * ones first.
 *
 * @param provider - The gateway.
 * @param signal - Aborts the request.
 * @returns The models, sorted for a menu.
 */
export async function listGatewayModels(
  provider: GatewayProvider,
  signal?: AbortSignal,
): Promise<GatewayModel[]> {
  const { name, modelsUrl, recommendedModels } = GATEWAYS[provider];
  const response = await fetch(modelsUrl, { signal });
  if (!response.ok) {
    throw new Error(`${name} answered with status ${response.status}.`);
  }
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error(`${name} returned an invalid model list.`);
  }

  const rank = (id: string) => {
    const index = recommendedModels.indexOf(id);
    return index === -1 ? recommendedModels.length : index;
  };
  return payload.data
    .flatMap((entry: unknown): GatewayModel[] => {
      const id =
        isRecord(entry) && typeof entry.id === 'string' ? entry.id.trim() : '';
      return isRecord(entry) && id && isAgentModel(provider, entry, id)
        ? [
            {
              id,
              label: modelLabel(provider, entry, id),
              recommended: recommendedModels.includes(id),
            },
          ]
        : [];
    })
    .sort(
      (left, right) =>
        rank(left.id) - rank(right.id) || left.label.localeCompare(right.label),
    );
}

/**
 * Why the browser got no answer it can read from a gateway. Gateways allow
 * browser requests, so the key or its credit is the usual cause.
 *
 * @param provider - The gateway.
 * @param apiKey - The key that was used.
 * @param signal - Aborts the check.
 * @returns A message for the admin.
 */
export async function explainUnreachableGateway(
  provider: GatewayProvider,
  apiKey: string,
  signal?: AbortSignal,
): Promise<string> {
  const { name, creditsUrl } = GATEWAYS[provider];
  const unknown = `${name} gave no answer that the browser can read. Check the API key and your internet connection, then try again.`;
  if (!creditsUrl) {
    return unknown;
  }
  try {
    const response = await fetch(creditsUrl, {
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      signal,
    });
    if (response.status === 401 || response.status === 403) {
      return `${name} refused the API key (${response.status}).`;
    }
    const payload: unknown = response.ok ? await response.json() : undefined;
    return isRecord(payload) && Number(payload.balance) <= 0
      ? `The ${name} account has no credit left. Add credit, or set up your own provider keys there.`
      : unknown;
  } catch {
    return unknown;
  }
}
