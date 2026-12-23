import { afterEach, describe, expect, it, vi } from 'vitest';
import { explainUnreachableGateway, listGatewayModels } from './gateways';

function stubModels(data: unknown, status = 200) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ data }, { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('listGatewayModels', () => {
  it('lists the Vercel language models with tools, recommended first', async () => {
    const model = { type: 'language', tags: ['tool-use'] };
    const fetchMock = stubModels([
      { ...model, id: 'zai/glm-5.3', name: 'GLM 5.3' },
      {
        ...model,
        id: 'anthropic/claude-opus-5.6',
        name: 'Claude Opus 5.6',
      },
      {
        ...model,
        id: 'anthropic/claude-sonnet-5.6',
        name: 'Claude Sonnet 5.6',
        context_window: 1_000_000,
        max_tokens: 128_000,
      },
      { ...model, id: 'anthropic/claude-sonnet-5.6-batch' },
      { id: 'openai/embedding', type: 'embedding', tags: ['tool-use'] },
      { id: 'vendor/no-tools', type: 'language', tags: [] },
      'junk',
    ]);
    await expect(listGatewayModels('vercel', ' gateway-key ')).resolves.toEqual(
      [
        {
          id: 'anthropic/claude-sonnet-5.6',
          label: 'Claude Sonnet 5.6',
          contextWindowTokens: 1_000_000,
          maxOutputTokens: 128_000,
          reasoningEfforts: [],
          recommended: true,
        },
        {
          id: 'anthropic/claude-opus-5.6',
          label: 'Claude Opus 5.6',
          reasoningEfforts: [],
          recommended: true,
        },
        {
          id: 'zai/glm-5.3',
          label: 'GLM 5.3',
          reasoningEfforts: [],
          recommended: false,
        },
      ],
    );
    // With the key, the gateway checks it and lists what the account can use
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://ai-gateway.vercel.sh/v1/models');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer gateway-key',
    );
  });

  it('lists the OpenRouter models with tools, without batch variants', async () => {
    const model = { supported_parameters: ['tools'] };
    stubModels([
      {
        ...model,
        id: 'z-ai/glm-5.3:free',
        name: 'GLM 5.3 (free)',
        context_length: 1_048_576,
        top_provider: { max_completion_tokens: 128_000 },
      },
      { ...model, id: 'z-ai/glm-5.3:batch' },
      { id: 'vendor/no-tools', supported_parameters: ['temperature'] },
    ]);
    await expect(
      listGatewayModels('openrouter', 'gateway-key'),
    ).resolves.toEqual([
      {
        id: 'z-ai/glm-5.3:free',
        label: 'GLM 5.3 (free)',
        contextWindowTokens: 1_048_576,
        maxOutputTokens: 128_000,
        reasoningEfforts: [],
        recommended: false,
      },
    ]);
  });

  it('fails on an error or an invalid answer', async () => {
    stubModels([], 503);
    await expect(listGatewayModels('vercel', ' gateway-key ')).rejects.toThrow(
      'status 503',
    );
    stubModels([], 401);
    await expect(listGatewayModels('vercel', 'wrong')).rejects.toThrow(
      'Vercel AI Gateway refused it (401).',
    );
    stubModels('nope');
    await expect(
      listGatewayModels('openrouter', 'gateway-key'),
    ).rejects.toThrow('OpenRouter returned an invalid model list.');
  });
});

describe('explainUnreachableGateway', () => {
  it.each([
    [() => Response.json({}, { status: 401 }), 'refused the API key (401)'],
    [() => Response.json({ balance: '0' }), 'has no credit left'],
    [
      () => Response.json({ balance: '5' }),
      'accepts the API key but refused the request',
    ],
    [() => Response.json({}, { status: 500 }), 'gave no answer'],
    [() => Promise.reject(new TypeError('Failed to fetch')), 'gave no answer'],
  ])('tells the cause apart on Vercel', async (answer, message) => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      answer(),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      explainUnreachableGateway('vercel', ' vck_1 '),
    ).resolves.toContain(message);
    const headers = new Headers(fetchMock.mock.calls[0]?.[1].headers);
    expect(headers.get('authorization')).toBe('Bearer vck_1');
  });
});
