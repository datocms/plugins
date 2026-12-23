/** How the fake Anthropic-compatible gateway differs from a full one. */
export type MockGatewayOptions = {
  apiKey?: string;
  maxOutputTokens?: number;
  rejects?: Array<'thinking' | 'cache_control'>;
  /** The status of a rejected field; 200 sends an error event in the stream. */
  rejectionStatus?: number;
  hasTools?: boolean;
  usesToolResults?: boolean;
  /** Sends the refusal of `max_tokens` as an error event in the stream. */
  streamsLimitError?: boolean;
};

type GatewayBody = {
  model: string;
  max_tokens: number;
  tools?: unknown[];
  thinking?: unknown;
  cache_control?: unknown;
  messages: Array<{ role: string; content: unknown }>;
};

const failure = (status: number, message: string) =>
  Response.json(
    { type: 'error', error: { type: 'invalid_request_error', message } },
    { status },
  );

const sse = (events: Array<{ type: string } & Record<string, unknown>>) =>
  new Response(
    events
      .map(
        (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      )
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );

/** Answers one `/v1/messages` request as a compatible gateway would. */
export function mockGatewayResponse(
  headers: Headers,
  body: GatewayBody,
  options: MockGatewayOptions = {},
): Response {
  const {
    apiKey = 'gateway-key',
    maxOutputTokens = 64_000,
    rejects = [],
    rejectionStatus = 400,
    hasTools = true,
    usesToolResults = true,
    streamsLimitError = false,
  } = options;

  if (
    headers.get('authorization') !== `Bearer ${apiKey}` &&
    headers.get('x-api-key') !== apiKey
  ) {
    return failure(401, 'invalid api key');
  }
  if (body.max_tokens > maxOutputTokens) {
    const message = `max_tokens must be at most ${maxOutputTokens}`;
    return streamsLimitError
      ? sse([
          { type: 'error', error: { type: 'invalid_request_error', message } },
        ])
      : failure(400, message);
  }
  if (rejects.some((field) => body[field] !== undefined)) {
    return rejectionStatus === 200
      ? sse([
          { type: 'error', error: { type: 'api_error', message: 'Bad field' } },
        ])
      : failure(rejectionStatus, 'Unknown field');
  }

  const lastMessage = JSON.stringify(body.messages.at(-1)?.content);
  const returnedCode = /Confirmation code: (\w+)/.exec(lastMessage)?.[1];
  const sentCode = /value \\?"(\w+)/.exec(lastMessage)?.[1];
  const isToolCall = Boolean(
    hasTools && body.tools && sentCode && !returnedCode,
  );
  const text = returnedCode && usesToolResults ? returnedCode : 'OK';

  return sse([
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    ...(isToolCall
      ? [
          {
            type: 'content_block_start',
            index: 0,
            content_block: {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'connection_test_echo',
              input: {},
            },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'input_json_delta', partial_json: '{"value":' },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'input_json_delta', partial_json: `"${sentCode}"}` },
          },
        ]
      : [
          {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'text', text: '' },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text },
          },
        ]),
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: {
        stop_reason: isToolCall ? 'tool_use' : 'end_turn',
        stop_sequence: null,
      },
      usage: { output_tokens: 5 },
    },
    { type: 'message_stop' },
  ]);
}
