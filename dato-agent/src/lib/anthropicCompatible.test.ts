import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type MockGatewayOptions,
  mockGatewayResponse,
} from '../test/mockGateway';
import {
  type EndpointConnection,
  parseEndpointUrl,
  preflightCommand,
  testEndpoint,
} from './anthropicCompatible';

const CONNECTION: EndpointConnection = {
  baseUrl: 'https://llm.example.com/anthropic',
  apiKey: 'gateway-key',
  authHeader: 'bearer',
  useCorsProxy: false,
};

function stubGateway(options?: MockGatewayOptions) {
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
    mockGatewayResponse(
      new Headers(init.headers),
      JSON.parse(String(init.body)),
      options,
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseEndpointUrl', () => {
  it.each([
    ['https://llm.example.com/anthropic', 'https://llm.example.com/anthropic'],
    [
      ' https://llm.example.com/anthropic/ ',
      'https://llm.example.com/anthropic',
    ],
    ['https://llm.example.com/api/v1', 'https://llm.example.com/api'],
    ['https://llm.example.com/v1/messages', 'https://llm.example.com'],
    ['http://localhost:4000', 'http://localhost:4000'],
  ])('reduces %s to its base', (value, baseUrl) => {
    expect(parseEndpointUrl(value)).toEqual({ baseUrl });
  });

  it.each([
    '',
    'llm.example.com',
    'http://llm.example.com',
    'https://user:secret@llm.example.com',
    'https://llm.example.com/?key=secret',
    'https://api.anthropic.com',
  ])('rejects %s', (value) => {
    expect(parseEndpointUrl(value).error).toBeTruthy();
  });
});

describe('testEndpoint', () => {
  it('passes a full gateway, with only the headers it must allow', async () => {
    const fetchMock = stubGateway();
    await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual({
      ok: true,
      capabilities: {
        maxOutputTokens: 64_000,
        reasoning: true,
        promptCaching: true,
      },
    });

    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('https://llm.example.com/anthropic/v1/messages');
      expect(init.redirect).toBe('error');
      expect([...new Headers(init.headers).keys()].sort()).toEqual([
        'anthropic-version',
        'authorization',
        'content-type',
      ]);
    }
  });

  it('sends the key as x-api-key when asked', async () => {
    const fetchMock = stubGateway();
    const result = await testEndpoint(
      { ...CONNECTION, authHeader: 'x-api-key' },
      'vendor/model',
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1].headers);
    expect(result.ok).toBe(true);
    expect(headers.get('x-api-key')).toBe('gateway-key');
    expect(headers.has('authorization')).toBe(false);
  });

  it('goes through the proxy with only the headers the proxy allows', async () => {
    const fetchMock = stubGateway();
    const result = await testEndpoint(
      { ...CONNECTION, authHeader: 'x-api-key', useCorsProxy: true },
      'vendor/model',
    );
    expect(result.ok).toBe(true);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe(
        'https://cors-proxy.datocms.com/?url=https%3A%2F%2Fllm.example.com%2Fanthropic%2Fv1%2Fmessages',
      );
      expect([...new Headers(init.headers).keys()].sort()).toEqual([
        'authorization',
        'content-type',
      ]);
    }
  });

  it.each([400, 500, 200])(
    'turns off the features a gateway rejects (status %i)',
    async (rejectionStatus) => {
      stubGateway({
        rejects: ['thinking', 'cache_control'],
        rejectionStatus,
        maxOutputTokens: 20_000,
      });
      await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual({
        ok: true,
        capabilities: {
          maxOutputTokens: 16_000,
          reasoning: false,
          promptCaching: false,
        },
      });
    },
  );

  it('reports a refused key without repeating it', async () => {
    stubGateway();
    const result = await testEndpoint(
      { ...CONNECTION, apiKey: 'wrong-key' },
      'vendor/model',
    );
    expect(result).toMatchObject({
      ok: false,
      step: 'connect',
      unreachable: false,
    });
    expect(JSON.stringify(result)).toContain('401');
    expect(JSON.stringify(result)).not.toContain('wrong-key');
  });

  it('tells an unreadable answer from an API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(
      testEndpoint(CONNECTION, 'vendor/model'),
    ).resolves.toMatchObject({ ok: false, unreachable: true });
  });

  it.each([
    [{ hasTools: false }, 'tools'],
    [{ usesToolResults: false }, 'tool_result'],
  ])('fails a model that cannot use tools: %o', async (options, step) => {
    stubGateway(options);
    await expect(
      testEndpoint(CONNECTION, 'vendor/model'),
    ).resolves.toMatchObject({ ok: false, step });
  });

  it('fails an answer that is not a message stream', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Sign in</html>')),
    );
    await expect(
      testEndpoint(CONNECTION, 'vendor/model'),
    ).resolves.toMatchObject({ ok: false, step: 'connect' });
  });

  it('rejects when it is aborted', async () => {
    stubGateway();
    const controller = new AbortController();
    controller.abort();
    await expect(
      testEndpoint(CONNECTION, 'vendor/model', controller.signal),
    ).rejects.toThrow();
  });
});

it('never puts the key in the preflight command', () => {
  const command = preflightCommand(CONNECTION, 'https://plugin.example.com');
  expect(command).toContain('https://llm.example.com/anthropic/v1/messages');
  expect(command).toContain('Origin: https://plugin.example.com');
  expect(command).not.toContain('gateway-key');
});
