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

/** Answers like a gateway, except where `intercept` gives another answer. */
function stubFlakyGateway(
  intercept: (
    body: Record<string, unknown>,
    index: number,
  ) => Response | undefined,
) {
  let index = 0;
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    return (
      intercept(body, index++) ??
      mockGatewayResponse(new Headers(init.headers), body)
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const overloaded = () =>
  Response.json(
    { type: 'error', error: { type: 'overloaded_error', message: 'Busy' } },
    { status: 529 },
  );

const ALL_CAPABILITIES = {
  maxOutputTokens: 64_000,
  reasoning: true,
  promptCaching: true,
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
      expect(init.redirect).toBe('manual');
      expect([...new Headers(init.headers).keys()].sort()).toEqual([
        'anthropic-version',
        'authorization',
        'content-type',
      ]);
    }
  });

  it('leaves the version header out for OpenRouter, whose CORS rules refuse it', async () => {
    const fetchMock = stubGateway();
    const result = await testEndpoint(
      { ...CONNECTION, baseUrl: 'https://openrouter.ai/api' },
      'vendor/model',
    );
    expect(result.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://openrouter.ai/api/v1/messages');
    expect([...new Headers(init?.headers).keys()].sort()).toEqual([
      'authorization',
      'content-type',
    ]);
  });

  describe('on Vercel, which hides its errors from browsers', () => {
    const vercel = { ...CONNECTION, baseUrl: 'https://ai-gateway.vercel.sh' };

    it('takes a hidden refusal as a limit or a feature it lacks', async () => {
      stubFlakyGateway((body) => {
        if (Number(body.max_tokens) > 32_000 || body.thinking) {
          throw new TypeError('Failed to fetch');
        }
        return undefined;
      });
      await expect(testEndpoint(vercel, 'vendor/model')).resolves.toEqual({
        ok: true,
        capabilities: {
          maxOutputTokens: 32_000,
          reasoning: false,
          promptCaching: true,
        },
      });
    }, 20_000);

    it.each([
      [128_000, 64_000],
      [20_000, 20_000],
    ])(
      'uses the documented limit of %i, whatever is refused once',
      async (documented, used) => {
        let failures = 2;
        const fetchMock = stubFlakyGateway(() => {
          if (failures-- > 0) throw new TypeError('Failed to fetch');
          return undefined;
        });
        const test = () =>
          testEndpoint(
            vercel,
            'vendor/model',
            undefined,
            undefined,
            documented,
          );
        // An outage fails the test: it doesn't save a lower limit
        await expect(test()).resolves.toMatchObject({ ok: false });
        await expect(test()).resolves.toMatchObject({
          ok: true,
          capabilities: { maxOutputTokens: used },
        });
        const limits = fetchMock.mock.calls.map(
          ([, init]) => JSON.parse(String(init.body)).max_tokens,
        );
        expect(new Set(limits)).toEqual(new Set([used]));
      },
      20_000,
    );

    it('fails as unreachable when every request is refused', async () => {
      stubFlakyGateway(() => {
        throw new TypeError('Failed to fetch');
      });
      await expect(testEndpoint(vercel, 'vendor/model')).resolves.toMatchObject(
        {
          ok: false,
          step: 'connect',
          unreachable: true,
        },
      );
    }, 20_000);
  });

  it('says when the account has no credit', async () => {
    stubFlakyGateway(() =>
      Response.json(
        { error: { code: 402, message: 'Insufficient credits' } },
        { status: 402 },
      ),
    );
    await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual(
      expect.objectContaining({
        ok: false,
        message: expect.stringMatching(
          /^The account has no credit left.*\(402\): .*Insufficient credits/,
        ),
      }),
    );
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

  it('keeps a feature on after one overloaded answer', async () => {
    let failures = 0;
    stubFlakyGateway((body) =>
      body.cache_control && failures++ === 0 ? overloaded() : undefined,
    );
    await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual({
      ok: true,
      capabilities: ALL_CAPABILITIES,
    });
  });

  it('fails, and turns nothing off, while the endpoint stays overloaded', async () => {
    stubFlakyGateway((body) => (body.cache_control ? overloaded() : undefined));
    const result = await testEndpoint(CONNECTION, 'vendor/model');
    expect(result).toMatchObject({ ok: false, step: 'features' });
    expect(JSON.stringify(result)).toContain('try again in a moment');
  });

  it('keeps the features on when the model misses one tool call', async () => {
    let misses = 0;
    stubFlakyGateway((body) =>
      body.tools && misses++ === 0
        ? mockGatewayResponse(
            new Headers({ 'x-api-key': 'gateway-key' }),
            body as Parameters<typeof mockGatewayResponse>[1],
            { hasTools: false },
          )
        : undefined,
    );
    await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual({
      ok: true,
      capabilities: ALL_CAPABILITIES,
    });
  });

  it('turns the features off when they are refused next to tools', async () => {
    stubFlakyGateway((body) =>
      body.tools && body.thinking
        ? Response.json({ error: { message: 'No' } }, { status: 400 })
        : undefined,
    );
    await expect(testEndpoint(CONNECTION, 'vendor/model')).resolves.toEqual({
      ok: true,
      capabilities: {
        maxOutputTokens: 64_000,
        reasoning: false,
        promptCaching: false,
      },
    });
  });

  it('tries a lower output limit when the refusal is in the stream', async () => {
    stubGateway({ maxOutputTokens: 20_000, streamsLimitError: true });
    await expect(
      testEndpoint(CONNECTION, 'vendor/model'),
    ).resolves.toMatchObject({
      ok: true,
      capabilities: { maxOutputTokens: 16_000 },
    });
  });

  it('shows the message of an error in the stream, not its JSON', async () => {
    stubGateway({ maxOutputTokens: 100, streamsLimitError: true });
    const result = await testEndpoint(CONNECTION, 'vendor/model');
    expect(result).toMatchObject({
      message:
        'The endpoint answered with an error: max_tokens must be at most 100',
    });
  });

  it('names a redirect instead of blaming CORS', async () => {
    // A real opaque redirect cannot be constructed.
    const redirect = Object.defineProperty(new Response(), 'type', {
      value: 'opaqueredirect',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => redirect),
    );
    const result = await testEndpoint(CONNECTION, 'vendor/model');
    expect(result).toMatchObject({ ok: false, unreachable: false });
    expect(JSON.stringify(result)).toContain('redirects to another');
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
