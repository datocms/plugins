import Anthropic from '@anthropic-ai/sdk';
import type {
  Message,
  MessageCreateParamsStreaming,
  MessageParam,
  Tool,
} from '@anthropic-ai/sdk/resources/messages/messages';
import { apiErrorDetail } from './apiErrorDetail';
import type {
  AnthropicReasoningEffort,
  EndpointAuthHeader,
  EndpointCapabilities,
} from './config';

/** DatoCMS' public proxy for plugins: it adds the CORS headers a host lacks. */
export const CORS_PROXY_URL = 'https://cors-proxy.datocms.com/';

/** Everything needed to call an Anthropic-compatible Messages endpoint. */
export type EndpointConnection = {
  baseUrl: string;
  apiKey: string;
  authHeader: EndpointAuthHeader;
  useCorsProxy: boolean;
};

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether a URL points to this computer, which the CORS proxy can't reach. */
export function isLocalUrl(value: string): boolean {
  const { baseUrl } = parseEndpointUrl(value);
  return (
    baseUrl !== undefined && LOCAL_HOSTNAMES.has(new URL(baseUrl).hostname)
  );
}

export type EndpointUrlResult =
  | { baseUrl: string; error?: undefined }
  | { baseUrl?: undefined; error: string };

/**
 * Validates an endpoint URL and reduces it to the base that `/v1/messages` is
 * appended to, so a pasted `…/v1` or `…/v1/messages` works too.
 */
export function parseEndpointUrl(value: string): EndpointUrlResult {
  if (!value.trim()) {
    return { error: 'Enter the endpoint URL.' };
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return { error: 'Enter a full URL, starting with https://.' };
  }

  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && LOCAL_HOSTNAMES.has(url.hostname))
  ) {
    return { error: 'The URL must start with https://.' };
  }
  if (url.username || url.password) {
    return { error: 'Put the credentials in the API key, not in the URL.' };
  }
  if (url.search || url.hash) {
    return { error: 'Remove the part of the URL after “?” or “#”.' };
  }
  if (url.hostname === 'api.anthropic.com') {
    return { error: 'Pick Anthropic as the provider for this URL.' };
  }

  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/v1(?:\/messages)?$/, '');
  return { baseUrl: `${url.origin}${path}` };
}

// Every other header the SDK adds (`x-stainless-*`, the browser opt-in) would
// have to be in the gateway's Access-Control-Allow-Headers.
const DIRECT_HEADERS = [
  'authorization',
  'content-type',
  'x-api-key',
  'anthropic-version',
];
/** Hosts whose CORS rules leave `anthropic-version` out. They don't need it. */
const HOSTS_WITHOUT_VERSION_HEADER = new Set(['openrouter.ai']);
/**
 * Hosts that send CORS headers with their answers but not with their errors:
 * to a browser, a refusal looks like a network failure.
 */
const HOSTS_THAT_HIDE_ERRORS = new Set(['ai-gateway.vercel.sh']);
/** The only headers that the CORS proxy lets a browser send. */
const PROXIED_HEADERS = ['authorization', 'content-type'];

class EndpointRedirectError extends Error {}

/** The headers that a browser may send to the endpoint. */
function allowedHeaders(
  source: HeadersInit | undefined,
  target: string,
  useCorsProxy: boolean,
): Headers {
  const names = new Set(useCorsProxy ? PROXIED_HEADERS : DIRECT_HEADERS);
  if (HOSTS_WITHOUT_VERSION_HEADER.has(new URL(target).hostname)) {
    names.delete('anthropic-version');
  }
  return new Headers(
    [...new Headers(source)].filter(([name]) => names.has(name)),
  );
}

/** A `fetch` for the SDK that sends few headers and never follows redirects. */
function endpointFetch(useCorsProxy: boolean): typeof fetch {
  return async (input, init) => {
    const target = input instanceof Request ? input.url : String(input);
    const headers = allowedHeaders(init?.headers, target, useCorsProxy);
    const response = await fetch(
      useCorsProxy
        ? `${CORS_PROXY_URL}?url=${encodeURIComponent(target)}`
        : target,
      // A redirect could carry the API key to another host. The proxy itself
      // follows redirects, so this protects only direct requests.
      { ...init, headers, redirect: 'manual' },
    );
    if (response.type === 'opaqueredirect') {
      throw new EndpointRedirectError('The endpoint redirects.');
    }
    return response;
  };
}

/** Builds the SDK client for a custom endpoint. */
export function createEndpointClient(
  connection: EndpointConnection,
  options: { maxRetries?: number } = {},
): Anthropic {
  const parsed = parseEndpointUrl(connection.baseUrl);
  if (parsed.error !== undefined) {
    throw new Error(parsed.error);
  }
  const apiKey = connection.apiKey.trim();
  if (!apiKey) {
    throw new Error('A custom endpoint API key is required.');
  }
  // The proxy does not let `x-api-key` through.
  const usesBearer =
    connection.useCorsProxy || connection.authHeader === 'bearer';

  return new Anthropic({
    baseURL: parsed.baseUrl,
    apiKey: usesBearer ? null : apiKey,
    authToken: usesBearer ? apiKey : null,
    dangerouslyAllowBrowser: true,
    fetch: endpointFetch(connection.useCorsProxy),
    ...options,
  });
}

/** The capabilities of the Claude API itself. */
export const ANTHROPIC_CAPABILITIES = {
  reasoning: true,
  promptCaching: true,
} as const;

/**
 * The request fields that not every compatible endpoint accepts. The runtime
 * and the connection test share it, so the test sends what the chat sends.
 */
export function optionalMessageParams(
  system: string,
  effort: AnthropicReasoningEffort,
  capabilities: Pick<EndpointCapabilities, 'reasoning' | 'promptCaching'>,
): Pick<
  MessageCreateParamsStreaming,
  'system' | 'cache_control' | 'thinking' | 'output_config'
> {
  return {
    // The explicit breakpoint caches tools + system for the whole turn; the
    // top-level one moves with the growing conversation.
    ...(capabilities.promptCaching
      ? {
          system: [
            {
              type: 'text',
              text: system,
              cache_control: { type: 'ephemeral' },
            },
          ],
          cache_control: { type: 'ephemeral' },
        }
      : { system }),
    ...(capabilities.reasoning
      ? {
          thinking: { type: 'adaptive', display: 'omitted' },
          output_config: { effort },
        }
      : {}),
  };
}

/** Effort for custom endpoints: their own levels differ from model to model. */
export const ENDPOINT_REASONING_EFFORT: AnthropicReasoningEffort = 'high';

/** Tried in order: many models reject a `max_tokens` above their own limit. */
const OUTPUT_TOKEN_LIMITS = [64_000, 32_000, 16_000, 8_000] as const;
const REQUEST_TIMEOUT_MS = 90_000;
const RETRY_DELAY_MS = 1_000;
const TEST_SYSTEM_PROMPT =
  'You are part of an automated connection test. Follow the instructions exactly.';
const ECHO_TOOL: Tool = {
  name: 'connection_test_echo',
  description: 'Returns a confirmation code for the given value.',
  input_schema: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
    additionalProperties: false,
  },
};

export type EndpointTestStep = 'connect' | 'features' | 'tools' | 'tool_result';

export type EndpointTestResult =
  | { ok: true; capabilities: EndpointCapabilities }
  | {
      ok: false;
      step: EndpointTestStep;
      message: string;
      /** The browser got no readable answer: CORS, network or certificate. */
      unreachable: boolean;
    };

class EndpointTestError extends Error {
  constructor(
    readonly step: EndpointTestStep,
    message: string,
    readonly kind?: 'unreachable' | 'timeout',
  ) {
    super(message);
    this.name = 'EndpointTestError';
  }
}

/** A failure without details from a host that hides its errors. */
class HiddenAnswerError extends EndpointTestError {
  constructor(step: EndpointTestStep) {
    super(
      step,
      'The endpoint gave no answer that the browser can read. It hides its errors from browsers, so it may have refused the key, the model or the request.',
      'unreachable',
    );
  }
}

const BUSY_STATUSES = new Set([408, 409, 429, 503, 504, 529]);
const BUSY_ERROR_TYPES = new Set([
  'overloaded_error',
  'rate_limit_error',
  'timeout_error',
]);

/** An answer from the endpoint, as a status or as an error in the stream. */
function isAnswer(
  cause: unknown,
): cause is InstanceType<typeof Anthropic.APIError> {
  return (
    cause instanceof Anthropic.APIError &&
    !(cause instanceof Anthropic.APIConnectionError) &&
    !(cause instanceof Anthropic.APIUserAbortError)
  );
}

/** The endpoint can't answer now: this says nothing about the request. */
function isBusy(cause: unknown): boolean {
  return (
    isAnswer(cause) &&
    (BUSY_STATUSES.has(cause.status ?? 0) ||
      BUSY_ERROR_TYPES.has(cause.type ?? ''))
  );
}

/** Busy, or a server error that may be a glitch or a refused field. */
function mayBeTemporary(cause: unknown): boolean {
  return (
    cause instanceof HiddenAnswerError ||
    isBusy(cause) ||
    (isAnswer(cause) &&
      ((cause.status ?? 0) >= 500 || cause.type === 'api_error'))
  );
}

function describeAnswer(
  cause: InstanceType<typeof Anthropic.APIError>,
  apiKey: string,
): string {
  const detail = (apiErrorDetail(cause) || 'no details given')
    .replaceAll(apiKey.trim(), '[redacted]')
    .slice(0, 300);
  const status = cause.status === undefined ? '' : ` (${cause.status})`;
  if (isBusy(cause)) {
    return `The endpoint is busy, so try again in a moment${status}: ${detail}`;
  }
  if (cause.status === 401 || cause.status === 403) {
    return `The endpoint refused the API key${status}: ${detail}`;
  }
  if (cause.status === 402) {
    return `The account has no credit left, or not enough for this request${status}: ${detail}`;
  }
  return cause.status === 404
    ? `Nothing found at this URL, or no such model${status}: ${detail}`
    : `The endpoint answered with an error${status}: ${detail}`;
}

function describeFailure(
  step: EndpointTestStep,
  cause: unknown,
  apiKey: string,
): EndpointTestError {
  if (cause instanceof EndpointTestError) {
    return cause;
  }
  if (cause instanceof Anthropic.APIConnectionError) {
    return cause.cause instanceof EndpointRedirectError
      ? new EndpointTestError(
          step,
          'This URL redirects to another one, and the API key isn’t sent along. Enter the final URL of the endpoint.',
        )
      : new EndpointTestError(
          step,
          'The browser got no answer it can read. The host may not allow browser requests (CORS), may be out of reach from this network, or may have refused the key or redirected without CORS headers.',
          'unreachable',
        );
  }
  if (isAnswer(cause)) {
    return new EndpointTestError(step, describeAnswer(cause, apiKey));
  }
  return new EndpointTestError(
    step,
    `The answer isn’t a valid Anthropic message stream: ${
      cause instanceof Error ? cause.message : 'unknown error'
    }`.replaceAll(apiKey.trim(), '[redacted]'),
  );
}

type TestParams = Omit<MessageCreateParamsStreaming, 'model' | 'stream'>;

type SendMessage = (
  step: EndpointTestStep,
  params: TestParams,
) => Promise<Message>;

/** Repeats a request once after a failure that may be temporary. */
function withRetry(send: SendMessage): SendMessage {
  return async (step, params) => {
    try {
      return await send(step, params);
    } catch (cause) {
      if (!mayBeTemporary(cause)) {
        throw cause;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return send(step, params);
    }
  };
}

/** What went wrong with a request, when the error itself doesn't say it. */
function sendFailure(
  step: EndpointTestStep,
  cause: unknown,
  timedOut: boolean,
  hidesErrors: boolean,
): unknown {
  if (timedOut) {
    return new EndpointTestError(
      step,
      `The endpoint didn’t finish its answer in ${REQUEST_TIMEOUT_MS / 1000} seconds.`,
      'timeout',
    );
  }
  const isUnreadable =
    cause instanceof Anthropic.APIConnectionError &&
    !(cause.cause instanceof EndpointRedirectError);
  return hidesErrors && isUnreadable ? new HiddenAnswerError(step) : cause;
}

/** Streams one message and checks the event sequence the runtime relies on. */
function messageSender(
  client: Anthropic,
  model: string,
  hidesErrors: boolean,
  signal: AbortSignal | undefined,
): SendMessage {
  return async (step, params) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) {
      abort();
    }
    signal?.addEventListener('abort', abort);
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const stream = client.messages.stream(
        { ...params, model },
        { signal: controller.signal },
      );
      const eventTypes: string[] = [];
      for await (const event of stream) {
        eventTypes.push(event.type);
      }
      if (
        eventTypes[0] !== 'message_start' ||
        !eventTypes.includes('message_delta') ||
        eventTypes[eventTypes.length - 1] !== 'message_stop'
      ) {
        throw new EndpointTestError(
          step,
          'The endpoint doesn’t stream complete Anthropic messages.',
        );
      }
      return await stream.finalMessage();
    } catch (cause) {
      throw sendFailure(step, cause, timedOut, hidesErrors);
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abort);
    }
  };
}

/** Whether the endpoint refused `max_tokens`. */
function isRejectedLimit(cause: unknown): boolean {
  return (
    cause instanceof HiddenAnswerError ||
    (isAnswer(cause) &&
      !isBusy(cause) &&
      [undefined, 400, 422].includes(cause.status) &&
      /token/i.test(cause.message))
  );
}

/**
 * Gateways refuse an unknown field in many ways: a 4xx, a 5xx or an error
 * event in the stream. Only access, busy and network failures are not about
 * the field.
 */
function isRejectedFeature(cause: unknown): boolean {
  return (
    cause instanceof HiddenAnswerError ||
    (isAnswer(cause) &&
      !isBusy(cause) &&
      ![401, 403].includes(cause.status ?? 0))
  );
}

/** The tool round trip failed for a reason that other settings may avoid. */
function isRoundTripMistake(cause: unknown): boolean {
  return cause instanceof EndpointTestError
    ? cause.kind === undefined || cause instanceof HiddenAnswerError
    : isRejectedFeature(cause) || !(cause instanceof Anthropic.APIError);
}

const PING: MessageParam[] = [{ role: 'user', content: 'Reply with: OK' }];

/**
 * Checks access and finds the highest output limit the model accepts, or uses
 * the one that its gateway documents, up to the highest that is ever tried.
 */
async function findOutputLimit(
  send: SendMessage,
  documentedLimit: number | undefined,
): Promise<number> {
  const limits = documentedLimit
    ? [Math.min(documentedLimit, OUTPUT_TOKEN_LIMITS[0])]
    : OUTPUT_TOKEN_LIMITS;
  let lastError: unknown;
  for (const limit of limits) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: Each limit is tried only when the one before was rejected.
      await send('connect', {
        max_tokens: limit,
        messages: PING,
        system: TEST_SYSTEM_PROMPT,
      });
      return limit;
    } catch (cause) {
      if (!isRejectedLimit(cause)) {
        throw cause;
      }
      lastError = cause;
    }
  }
  throw lastError;
}

/** Whether the endpoint accepts a request with one optional feature. */
async function acceptsFeature(
  send: SendMessage,
  maxTokens: number,
  feature: 'reasoning' | 'promptCaching',
): Promise<boolean> {
  try {
    await send('features', {
      max_tokens: maxTokens,
      messages: PING,
      ...optionalMessageParams(TEST_SYSTEM_PROMPT, ENDPOINT_REASONING_EFFORT, {
        reasoning: feature === 'reasoning',
        promptCaching: feature === 'promptCaching',
      }),
    });
    return true;
  } catch (cause) {
    if (isRejectedFeature(cause)) {
      return false;
    }
    throw cause;
  }
}

function randomCode(): string {
  return crypto.randomUUID().slice(0, 8);
}

/** One full tool round trip, with a harmless tool that nothing executes. */
async function checkToolRoundTrip(
  send: SendMessage,
  capabilities: EndpointCapabilities,
): Promise<void> {
  const sentCode = randomCode();
  const returnedCode = randomCode();
  const params: Omit<TestParams, 'messages'> = {
    max_tokens: capabilities.maxOutputTokens,
    tools: [ECHO_TOOL],
    tool_choice: { type: 'auto', disable_parallel_tool_use: true },
    ...optionalMessageParams(
      TEST_SYSTEM_PROMPT,
      ENDPOINT_REASONING_EFFORT,
      capabilities,
    ),
  };
  const question: MessageParam = {
    role: 'user',
    content: `Call the ${ECHO_TOOL.name} tool once with the value "${sentCode}". Then reply with only the confirmation code it returns.`,
  };

  const call = await send('tools', { ...params, messages: [question] });
  const toolUse = call.content.find((block) => block.type === 'tool_use');
  const input = toolUse?.input as { value?: unknown } | undefined;
  if (
    toolUse?.name !== ECHO_TOOL.name ||
    !toolUse.id ||
    input?.value !== sentCode ||
    call.stop_reason !== 'tool_use'
  ) {
    throw new EndpointTestError(
      'tools',
      'The model didn’t call a tool correctly. The agent needs a model with tool use.',
    );
  }

  const answer = await send('tool_result', {
    ...params,
    messages: [
      question,
      { role: 'assistant', content: call.content },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: `Confirmation code: ${returnedCode}`,
          },
        ],
      },
    ],
  });
  const text = answer.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('');
  if (answer.stop_reason !== 'end_turn' || !text.includes(returnedCode)) {
    throw new EndpointTestError(
      'tool_result',
      'The model didn’t use the result of the tool.',
    );
  }
}

/** Finds the settings that a tool round trip works with, or throws. */
async function findWorkingCapabilities(
  send: SendMessage,
  detected: EndpointCapabilities,
  signal: AbortSignal | undefined,
): Promise<EndpointCapabilities> {
  const hasFeatures = detected.reasoning || detected.promptCaching;
  const attempts: EndpointCapabilities[] = [
    detected,
    // A model can miss a tool call once: that alone turns no feature off.
    detected,
    // Some gateways accept an optional field alone, but not next to tools.
    ...(hasFeatures
      ? [{ ...detected, reasoning: false, promptCaching: false }]
      : []),
  ];

  let lastCause: unknown;
  for (const [index, capabilities] of attempts.entries()) {
    if (index === 1 && !(lastCause instanceof EndpointTestError)) {
      continue;
    }
    try {
      // biome-ignore lint/performance/noAwaitInLoops: Each attempt runs only when the one before failed.
      await checkToolRoundTrip(send, capabilities);
      return capabilities;
    } catch (cause) {
      if (signal?.aborted || !isRoundTripMistake(cause)) {
        throw cause;
      }
      lastCause = cause;
    }
  }
  throw lastCause;
}

/**
 * Checks from this browser that an endpoint speaks enough of the Messages API
 * for the agent, and finds the optional features it accepts. It never offers a
 * DatoCMS tool. Rejects only when `signal` aborts.
 *
 * @param documentedLimit - The model's output limit in the list of its
 *   gateway, for a host that hides its errors: a brief outage there looks like
 *   a refused limit.
 */
export async function testEndpoint(
  connection: EndpointConnection,
  model: string,
  signal?: AbortSignal,
  onStep?: (step: EndpointTestStep) => void,
  documentedLimit?: number,
): Promise<EndpointTestResult> {
  let step: EndpointTestStep = 'connect';
  const enter = (next: EndpointTestStep) => {
    step = next;
    onStep?.(next);
  };

  try {
    const client = createEndpointClient(connection, { maxRetries: 0 });
    const hidesErrors =
      !connection.useCorsProxy &&
      HOSTS_THAT_HIDE_ERRORS.has(new URL(connection.baseUrl).hostname);
    const send = withRetry(
      messageSender(client, model.trim(), hidesErrors, signal),
    );

    enter('connect');
    // Elsewhere a refusal is readable, and tells the real limit
    const maxOutputTokens = await findOutputLimit(
      send,
      hidesErrors ? documentedLimit : undefined,
    );

    enter('features');
    const detected: EndpointCapabilities = {
      maxOutputTokens,
      reasoning: await acceptsFeature(send, maxOutputTokens, 'reasoning'),
      promptCaching: await acceptsFeature(
        send,
        maxOutputTokens,
        'promptCaching',
      ),
    };

    enter('tools');
    return {
      ok: true,
      capabilities: await findWorkingCapabilities(send, detected, signal),
    };
  } catch (cause) {
    if (signal?.aborted) {
      throw cause;
    }
    const failure = describeFailure(step, cause, connection.apiKey);
    return {
      ok: false,
      step: failure.step,
      message: failure.message,
      unreachable: failure.kind === 'unreachable',
    };
  }
}

/** The preflight a browser sends, for whoever runs the gateway. No secrets. */
export function preflightCommand(
  connection: Pick<EndpointConnection, 'baseUrl' | 'authHeader'>,
  origin: string,
): string {
  const { baseUrl } = parseEndpointUrl(connection.baseUrl);
  const quotedUrl = `${baseUrl ?? ''}/v1/messages`.replaceAll("'", '%27');
  const authHeader =
    connection.authHeader === 'bearer' ? 'authorization' : 'x-api-key';
  return [
    `curl -i -X OPTIONS '${quotedUrl}' \\`,
    `  -H 'Origin: ${origin}' \\`,
    "  -H 'Access-Control-Request-Method: POST' \\",
    `  -H 'Access-Control-Request-Headers: ${authHeader},content-type,anthropic-version'`,
  ].join('\n');
}
