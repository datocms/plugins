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
    await expect(listGatewayModels('vercel')).resolves.toEqual([
      {
        id: 'anthropic/claude-sonnet-5.6',
        label: 'Claude Sonnet 5.6 · 1M context · 128K output',
        recommended: true,
      },
      {
        id: 'anthropic/claude-opus-5.6',
        label: 'Claude Opus 5.6',
        recommended: true,
      },
      { id: 'zai/glm-5.3', label: 'GLM 5.3', recommended: false },
    ]);
    // The list is public: no key goes with the request
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://ai-gateway.vercel.sh/v1/models',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toBeUndefined();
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
    await expect(listGatewayModels('openrouter')).resolves.toEqual([
      {
        id: 'z-ai/glm-5.3:free',
        label: 'GLM 5.3 (free) · 1,048,576 context · 128K output',
        recommended: false,
      },
    ]);
  });

  it('fails on an error or an invalid answer', async () => {
    stubModels([], 503);
    await expect(listGatewayModels('vercel')).rejects.toThrow('status 503');
    stubModels('nope');
    await expect(listGatewayModels('openrouter')).rejects.toThrow(
      'OpenRouter returned an invalid model list.',
    );
  });
});

describe('explainUnreachableGateway', () => {
  it.each([
    [() => Response.json({}, { status: 401 }), 'refused the API key (401)'],
    [() => Response.json({ balance: '0' }), 'has no credit left'],
    [() => Response.json({ balance: '5.00' }), 'gave no answer'],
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
