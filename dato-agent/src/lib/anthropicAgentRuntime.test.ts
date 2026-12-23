import Anthropic from '@anthropic-ai/sdk';
import type {
  ContentBlock,
  Message,
  MessageCreateParamsStreaming,
  MessageStreamEvent,
  ToolResultBlockParam,
  ToolUseBlock,
} from '@anthropic-ai/sdk/resources/messages/messages';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { mockGatewayResponse } from '../test/mockGateway';
import type {
  AgentAnthropicFileClient,
  AgentAnthropicMessageCreateParamsStreaming,
  AgentAnthropicMessageStream,
  AgentAnthropicMessagesClient,
  AgentRuntimeAttachment,
  AgentRuntimeEvent,
  AgentRuntimeHandle,
  AgentTurnResult,
} from './agentRuntime';
import {
  ANTHROPIC_FAST_MODE_BETA,
  ANTHROPIC_FILES_API_BETA,
  CONTEXT_WINDOW_ERROR_MESSAGE,
  createAgentRepairPolicy,
  createAgentRuntime,
  DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS,
  MAX_AGENT_HISTORY_CHARACTERS,
  MAX_AGENT_REQUEST_CHARACTERS,
  MAX_AGENT_TOOL_CALLS_PER_TURN,
  MAX_CURRENT_FORM_STATE_FIELDS,
  MAX_DISTINCT_MODEL_SCHEMAS_PER_TURN,
  MAX_PRESENTED_ASSETS,
  MAX_PRESENTED_FIELDS,
  MAX_PRESENTED_MODELS,
  MAX_PRESENTED_USERS,
  MAX_TOOL_RESULT_CHARACTERS,
  MAX_TOOL_RESULT_CHARACTERS_PER_TURN,
  normalizeAgentHistory,
  OUTPUT_LIMIT_ERROR_MESSAGE,
  OUTPUT_LIMIT_RETRY_LABEL,
} from './agentRuntime';
import { MAX_CONVERSATION_MESSAGE_CHARACTERS } from './conversations';
import type {
  DatoMcpClient,
  DatoMcpToolDescriptor,
  DatoMcpToolResult,
} from './datoMcpClient';
import {
  DATO_SCRIPT_OUTCOME_MARKER_PREFIX,
  type DatoScriptOutcomeV1,
} from './datoScriptOutcome';
import { DatoMcpAuthenticationError } from './mcpAuthentication';

const ANTHROPIC_MODEL = 'claude-sonnet-4-6';

function message(
  id: string,
  content: ContentBlock[],
  stopReason: Message['stop_reason'] = 'end_turn',
): Message {
  return {
    id,
    container: null,
    content,
    model: ANTHROPIC_MODEL,
    role: 'assistant',
    stop_details: null,
    stop_reason: stopReason,
    stop_sequence: null,
    type: 'message',
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      inference_geo: null,
      input_tokens: 1,
      output_tokens: 1,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: 'standard',
    },
  };
}

function textBlock(text: string): ContentBlock {
  return {
    citations: null,
    text,
    type: 'text',
  };
}

function thinkingBlock(
  thinking = 'I should inspect the current project.',
): ContentBlock {
  return {
    signature: 'thinking-signature',
    thinking,
    type: 'thinking',
  };
}

function toolUse(id: string, name: string, input: unknown): ToolUseBlock {
  return {
    caller: { type: 'direct' },
    id,
    input,
    name,
    type: 'tool_use',
  };
}

function eventsFor(
  finalMessage: Message,
  options: {
    redactedThinking?: boolean;
    textDeltas?: string[];
    thinkingDelta?: string;
  } = {},
): MessageStreamEvent[] {
  const events: MessageStreamEvent[] = [
    {
      type: 'message_start',
      message: {
        ...finalMessage,
        content: [],
        stop_reason: null,
      },
    },
  ];
  let blockIndex = 0;

  if (options.thinkingDelta) {
    events.push(
      {
        type: 'content_block_start',
        index: blockIndex,
        content_block: {
          signature: '',
          thinking: '',
          type: 'thinking',
        },
      },
      {
        type: 'content_block_delta',
        index: blockIndex,
        delta: {
          thinking: options.thinkingDelta,
          type: 'thinking_delta',
        },
      },
      {
        type: 'content_block_stop',
        index: blockIndex,
      },
    );
    blockIndex += 1;
  }

  if (options.redactedThinking) {
    events.push(
      {
        type: 'content_block_start',
        index: blockIndex,
        content_block: {
          data: 'opaque-thinking',
          type: 'redacted_thinking',
        },
      },
      {
        type: 'content_block_stop',
        index: blockIndex,
      },
    );
    blockIndex += 1;
  }

  const textDeltas = options.textDeltas ?? [];
  if (textDeltas.length > 0) {
    events.push({
      type: 'content_block_start',
      index: blockIndex,
      content_block: {
        citations: null,
        text: '',
        type: 'text',
      },
    });
    for (const text of textDeltas) {
      events.push({
        type: 'content_block_delta',
        index: blockIndex,
        delta: {
          text,
          type: 'text_delta',
        },
      });
    }
    events.push({
      type: 'content_block_stop',
      index: blockIndex,
    });
  }

  events.push({
    type: 'message_stop',
  });
  return events;
}

class FakeAnthropicStream implements AgentAnthropicMessageStream {
  constructor(
    private readonly events: MessageStreamEvent[],
    private readonly final: Message,
  ) {}

  async *[Symbol.asyncIterator](): AsyncIterator<MessageStreamEvent> {
    for (const event of this.events) {
      yield event;
    }
  }

  async finalMessage(): Promise<Message> {
    return this.final;
  }
}

class QueueAnthropicClient implements AgentAnthropicMessagesClient {
  readonly requests: AgentAnthropicMessageCreateParamsStreaming[] = [];
  readonly signals: Array<AbortSignal | undefined> = [];

  constructor(private readonly messages: Array<Message | Error>) {}

  stream(
    params: AgentAnthropicMessageCreateParamsStreaming,
    options?: { signal?: AbortSignal },
  ): AgentAnthropicMessageStream {
    this.requests.push(params);
    this.signals.push(options?.signal);
    const next = this.messages.shift();
    if (!next) {
      throw new Error('No fake Anthropic message was queued.');
    }
    if (next instanceof Error) {
      throw next;
    }

    return new FakeAnthropicStream(
      eventsFor(next, {
        redactedThinking:
          !next.content.some((block) => block.type === 'thinking') &&
          next.content.some((block) => block.type === 'redacted_thinking'),
        textDeltas: next.content
          .filter(
            (block): block is Extract<ContentBlock, { type: 'text' }> =>
              block.type === 'text',
          )
          .map((block) => block.text),
        thinkingDelta: next.content.some((block) => block.type === 'thinking')
          ? 'Inspecting DatoCMS.'
          : undefined,
      }),
      next,
    );
  }
}

class QueueAnthropicFileClient implements AgentAnthropicFileClient {
  readonly uploads: AgentRuntimeAttachment[] = [];
  readonly signals: Array<AbortSignal | undefined> = [];
  readonly deleted: string[] = [];

  constructor(private readonly results: Array<string | Error>) {}

  async upload(
    attachment: AgentRuntimeAttachment,
    options?: { signal?: AbortSignal },
  ): Promise<{ id: string }> {
    this.uploads.push(attachment);
    this.signals.push(options?.signal);
    const next = this.results.shift();
    if (!next) throw new Error('No fake Anthropic file result was queued.');
    if (next instanceof Error) throw next;
    return { id: next };
  }

  async delete(fileId: string): Promise<void> {
    this.deleted.push(fileId);
  }
}

const MCP_TOOLS: readonly DatoMcpToolDescriptor[] = [
  {
    name: 'whoami',
    description: 'Read the current DatoCMS identity.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_schema',
    description: 'Read the current project schema.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string' },
      },
    },
  },
  {
    name: 'upsert_and_execute_safe_script',
    description: 'Run a read-only DatoCMS script.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string' },
      },
    },
  },
  {
    name: 'view_script',
    description: 'Read a saved DatoCMS script.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'upsert_and_execute_unsafe_script',
    description: 'Run a DatoCMS script that can change content.',
    inputSchema: {
      type: 'object',
      properties: {
        site_id: { type: 'string' },
      },
    },
  },
];

function mcpClientWith(
  callImplementation: (
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<DatoMcpToolResult> = async () => ({
    content: '{"ok":true}',
    isError: false,
  }),
): {
  client: DatoMcpClient;
  listTools: ReturnType<typeof vi.fn>;
  callTool: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
} {
  const listTools = vi.fn(async () => MCP_TOOLS);
  const callTool = vi.fn(
    async (
      call: { name: string; arguments: Record<string, unknown> },
      signal?: AbortSignal,
    ) => await callImplementation(call.name, call.arguments, signal),
  );
  const close = vi.fn(async () => undefined);

  return {
    client: {
      listTools,
      callTool,
      close,
    },
    listTools,
    callTool,
    close,
  };
}

function runtimeWith(
  anthropicClient: AgentAnthropicMessagesClient | undefined,
  datoMcpClient: DatoMcpClient,
  overrides: Partial<Parameters<typeof createAgentRuntime>[0]> = {},
): AgentRuntimeHandle {
  return createAgentRuntime({
    provider: 'anthropic',
    anthropicClient,
    datoMcpClient,
    mcpAccessToken: 'mcp-token',
    context: {
      siteId: 'site-1',
      environment: 'sandbox-1',
      isEnvironmentPrimary: false,
    },
    navigation: {
      openRecord: vi.fn(),
      showRecords: vi.fn(),
      presentRecords: vi.fn(),
      presentFields: vi.fn(),
      readCurrentRecordLiveFormState: vi.fn(),
      presentAssets: vi.fn(),
    },
    model: ANTHROPIC_MODEL,
    reasoningEffort: 'xhigh',
    ...overrides,
  });
}

function attachment({
  id,
  filename,
  mimeType,
  content,
}: {
  id: string;
  filename: string;
  mimeType: string;
  content: string | Uint8Array;
}): AgentRuntimeAttachment {
  const blobContent =
    typeof content === 'string'
      ? content
      : (() => {
          const buffer = new ArrayBuffer(content.byteLength);
          new Uint8Array(buffer).set(content);
          return buffer;
        })();
  const file = new Blob([blobContent], { type: mimeType });
  return {
    id,
    filename,
    mimeType,
    size: file.size,
    lastModified: 1_700_000_000_000,
    file,
  };
}

function docxAttachment({
  id = 'local-docx',
  filename = 'brief.docx',
}: {
  id?: string;
  filename?: string;
} = {}): AgentRuntimeAttachment {
  const content = zipSync(
    {
      '[Content_Types].xml': strToU8(`<?xml version="1.0"?>
        <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
          <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
          <Default Extension="xml" ContentType="application/xml" />
          <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" />
        </Types>`),
      '_rels/.rels': strToU8(`<?xml version="1.0"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml" />
        </Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>Quarterly launch plan</w:t></w:r></w:p>
            <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Marketing</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
          </w:body>
        </w:document>`),
    },
    { level: 9 },
  );
  return attachment({
    id,
    filename,
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    content,
  });
}

async function drain(
  stream: AsyncGenerator<AgentRuntimeEvent, AgentTurnResult>,
): Promise<{ events: AgentRuntimeEvent[]; result: AgentTurnResult }> {
  const events: AgentRuntimeEvent[] = [];

  while (true) {
    // biome-ignore lint/performance/noAwaitInLoops: Capturing an async generator's return value requires ordered iteration.
    const next = await stream.next();
    if (next.done) {
      return { events, result: next.value };
    }
    events.push(next.value);
  }
}

function providerError(
  status: number | undefined,
  message: string,
  type?: string,
): Error {
  return Object.assign(new Error(message), {
    ...(status === undefined ? {} : { status }),
    ...(type ? { type } : {}),
  });
}

function unsafeScriptInput(
  filename = 'update-title.ts',
): Record<string, unknown> {
  return {
    site_id: 'site-1',
    environment: 'sandbox-1',
    name: `script://dato-agent/site-1/sandbox-1/${filename}`,
    body: {
      mode: 'full',
      content: 'await client.items.update("item-1", { title: "Updated" });',
    },
    method_tokens: ['m.items.update.signature'],
  };
}

function scriptOutcome(
  scriptName: string,
  overrides: Partial<DatoScriptOutcomeV1> = {},
): DatoScriptOutcomeV1 {
  return {
    version: 1,
    kind: 'dato_script_outcome',
    status: 'failed',
    failureCode: 'typescript_compilation',
    executionState: 'not_started',
    projectChangeState: 'none',
    recovery: 'fix_and_review',
    scriptName,
    message: 'The TypeScript did not compile.',
    ...overrides,
  };
}

function outcomeMarker(
  outcome: DatoScriptOutcomeV1,
  diagnostic = 'TypeScript compilation failed.\nLine 3 is invalid.',
): string {
  return `${DATO_SCRIPT_OUTCOME_MARKER_PREFIX}${JSON.stringify(
    outcome,
  )}\n${diagnostic}`;
}

function lastMessageContent(request: MessageCreateParamsStreaming): unknown[] {
  const content = request.messages.at(-1)?.content;
  if (!Array.isArray(content)) {
    throw new Error('Expected a block-based final request message.');
  }
  return content;
}

function isToolResultBlock(value: unknown): value is ToolResultBlockParam {
  return (
    value !== null &&
    typeof value === 'object' &&
    'type' in value &&
    value.type === 'tool_result'
  );
}

describe('AnthropicAgentRuntime', () => {
  it('rejects an oversized message before contacting Anthropic or DatoCMS', async () => {
    const anthropic = new QueueAnthropicClient([]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const { result } = await drain(
      runtime.streamTurn({
        message: 'x'.repeat(MAX_CONVERSATION_MESSAGE_CHARACTERS + 1),
      }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: {
        code: 'invalid_request',
        message: `A message cannot exceed ${MAX_CONVERSATION_MESSAGE_CHARACTERS.toLocaleString()} characters.`,
        retryable: false,
      },
    });
    expect(anthropic.requests).toHaveLength(0);
    expect(mcp.listTools).not.toHaveBeenCalled();
  });

  it('uploads current and retained files once, references them in Messages, and cleans them up', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-files', [textBlock('Read both files.')]),
    ]);
    const files = new QueueAnthropicFileClient([
      'anthropic-file-history',
      'anthropic-file-current',
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      anthropicFileClient: files,
      fastMode: true,
      model: 'claude-opus-4-8',
    });
    const historyAttachment = attachment({
      id: 'local-history',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      content: 'Earlier notes',
    });
    const currentAttachment = attachment({
      id: 'local-current',
      filename: 'diagram.png',
      mimeType: 'image/png',
      content: 'png-bytes',
    });

    const { result } = await drain(
      runtime.streamTurn({
        history: [
          {
            role: 'user',
            text: 'Read these notes.',
            attachments: [historyAttachment],
          },
          { role: 'assistant', text: 'Ready for the next file.' },
        ],
        message: 'Compare them with this image.',
        attachments: [currentAttachment],
      }),
    );

    expect(result.status).toBe('completed');
    expect(files.uploads).toMatchObject([historyAttachment, currentAttachment]);
    const request = anthropic
      .requests[0] as AgentAnthropicMessageCreateParamsStreaming;
    expect(request.betas).toEqual([
      ANTHROPIC_FILES_API_BETA,
      ANTHROPIC_FAST_MODE_BETA,
    ]);
    expect(request.speed).toBe('fast');
    expect(request.messages).toEqual([
      {
        role: 'user',
        content: [
          {
            type: 'document',
            source: { type: 'file', file_id: 'anthropic-file-history' },
            title: 'notes.txt',
          },
          { type: 'text', text: 'Read these notes.' },
        ],
      },
      { role: 'assistant', content: 'Ready for the next file.' },
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'file', file_id: 'anthropic-file-current' },
          },
          { type: 'text', text: 'Compare them with this image.' },
        ],
      },
    ]);
    expect(files.deleted).toEqual([
      'anthropic-file-history',
      'anthropic-file-current',
    ]);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('reuses one Anthropic file ID through tool continuations without re-uploading bytes', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-file-tool',
        [toolUse('toolu-file-whoami', 'whoami', {})],
        'tool_use',
      ),
      message('msg-file-done', [textBlock('The file and project agree.')]),
    ]);
    const files = new QueueAnthropicFileClient(['anthropic-file-one']);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      anthropicFileClient: files,
    });

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Compare this with the project.',
        attachments: [
          attachment({
            id: 'local-one',
            filename: 'notes.txt',
            mimeType: 'text/plain',
            content: 'project notes',
          }),
        ],
      }),
    );

    expect(result.status).toBe('completed');
    expect(files.uploads).toHaveLength(1);
    expect(anthropic.requests).toHaveLength(2);
    for (const request of anthropic.requests) {
      expect(
        (
          request as MessageCreateParamsStreaming & {
            betas?: readonly string[];
          }
        ).betas,
      ).toEqual([ANTHROPIC_FILES_API_BETA]);
    }
    expect(anthropic.requests[1]?.messages[0]).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'document',
          source: { type: 'file', file_id: 'anthropic-file-one' },
        },
        { type: 'text', text: 'Compare this with the project.' },
      ],
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(files.deleted).toEqual(['anthropic-file-one']);
  });

  it('extracts a valid DOCX into bounded plain text before Anthropic upload without mutating the raw attachment', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-docx', [textBlock('I read the launch plan.')]),
    ]);
    const files = new QueueAnthropicFileClient(['anthropic-file-docx-text']);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      anthropicFileClient: files,
    });
    const document = docxAttachment();
    const originalFile = document.file;

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Read this brief.',
        attachments: [document],
      }),
    );

    expect(result.status).toBe('completed');
    expect(files.uploads).toHaveLength(1);
    const uploaded = files.uploads[0];
    expect(uploaded).toMatchObject({
      id: 'local-docx',
      filename: 'brief.docx.txt',
      mimeType: 'text/plain',
    });
    expect(uploaded?.file).not.toBe(originalFile);
    await expect(uploaded?.file.text()).resolves.toContain(
      'Quarterly launch plan',
    );
    await expect(uploaded?.file.text()).resolves.toContain('Owner\tMarketing');
    expect(document).toMatchObject({
      filename: 'brief.docx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      file: originalFile,
    });
    const request = anthropic.requests[0] as MessageCreateParamsStreaming & {
      betas?: readonly string[];
    };
    expect(request.betas).toEqual([ANTHROPIC_FILES_API_BETA]);
    expect(request.messages[0]).toMatchObject({
      role: 'user',
      content: [
        {
          type: 'document',
          source: { type: 'file', file_id: 'anthropic-file-docx-text' },
          title: 'brief.docx',
        },
        { type: 'text', text: 'Read this brief.' },
      ],
    });
    expect(files.deleted).toEqual(['anthropic-file-docx-text']);
  });

  it('keeps a malformed modern Office document metadata-only instead of claiming to read it', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-malformed-docx', [
        textBlock('I could not read the malformed document.'),
      ]),
    ]);
    const files = new QueueAnthropicFileClient([]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      anthropicFileClient: files,
    });
    const document = attachment({
      id: 'local-malformed-docx',
      filename: 'broken.docx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: 'not-a-zip',
    });

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Read this document if possible.',
        attachments: [document],
      }),
    );

    expect(result.status).toBe('completed');
    expect(files.uploads).toHaveLength(0);
    const request = anthropic.requests[0] as MessageCreateParamsStreaming & {
      betas?: readonly string[];
    };
    expect(request.betas).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain(
      'HOST-PROVIDED LOCAL FILE AVAILABILITY',
    );
    expect(JSON.stringify(request.messages)).toContain(
      'not a valid or supported ZIP-based document',
    );
    expect(JSON.stringify(request.messages)).toContain('not_supplied_to_model');
    expect(JSON.stringify(request.messages)).not.toContain('file_id');
  });

  it.each([
    ['contract.doc', 'application/msword'],
    ['budget.xls', 'application/vnd.ms-excel'],
    ['slides.ppt', 'application/vnd.ms-powerpoint'],
  ])(
    'keeps legacy Office attachment %s metadata-only with clear conversion guidance',
    async (filename, mimeType) => {
      const anthropic = new QueueAnthropicClient([
        message('msg-legacy-office', [
          textBlock('The legacy file remains available as an attachment.'),
        ]),
      ]);
      const files = new QueueAnthropicFileClient([]);
      const mcp = mcpClientWith();
      const createDatoAsset = vi.fn(async () => ({
        uploadId: 'upload-created',
        filename,
        url: 'https://example.com/file',
        mimeType,
      }));
      const runtime = runtimeWith(anthropic, mcp.client, {
        anthropicFileClient: files,
        createDatoAsset,
      });
      const document = attachment({
        id: `local-${filename}`,
        filename,
        mimeType,
        content: 'legacy-office-bytes',
      });

      const { result } = await drain(
        runtime.streamTurn({
          message: 'Keep this attached for a possible asset import.',
          attachments: [document],
        }),
      );

      expect(result.status).toBe('completed');
      expect(files.uploads).toHaveLength(0);
      const request = anthropic.requests[0] as MessageCreateParamsStreaming & {
        betas?: readonly string[];
      };
      expect(request.betas).toBeUndefined();
      expect(JSON.stringify(request.messages)).toContain(`local-${filename}`);
      expect(JSON.stringify(request.messages)).toContain(
        'Convert this file to DOCX, XLSX, PPTX, or PDF',
      );
      expect(request.tools?.map((tool) => tool.name)).toContain(
        'create_dato_asset',
      );
      expect(createDatoAsset).not.toHaveBeenCalled();
    },
  );

  it('requires an injectable or API-key-backed Anthropic Files transport only when files are attached', async () => {
    const anthropic = new QueueAnthropicClient([]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const document = attachment({
      id: 'local-pdf',
      filename: 'brief.pdf',
      mimeType: 'application/pdf',
      content: '%PDF-brief',
    });

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Read this brief.',
        attachments: [document],
      }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_request', retryable: false },
    });
    expect(result.error?.message).toContain(
      'Anthropic file reading is unavailable',
    );
    expect(anthropic.requests).toHaveLength(0);
    expect(mcp.listTools).not.toHaveBeenCalled();
  });

  it('deletes already-uploaded Anthropic files when a later upload fails', async () => {
    const anthropic = new QueueAnthropicClient([]);
    const files = new QueueAnthropicFileClient([
      'anthropic-file-first',
      new Error('Files API unavailable'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      anthropicFileClient: files,
    });

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Compare these files.',
        attachments: [
          attachment({
            id: 'local-first',
            filename: 'first.txt',
            mimeType: 'text/plain',
            content: 'first',
          }),
          attachment({
            id: 'local-second',
            filename: 'second.txt',
            mimeType: 'text/plain',
            content: 'second',
          }),
        ],
      }),
    );

    expect(result.status).toBe('failed');
    expect(files.deleted).toEqual(['anthropic-file-first']);
    expect(anthropic.requests).toHaveLength(0);
    expect(mcp.listTools).not.toHaveBeenCalled();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('builds a native Anthropic request with direct MCP tools, context, and history', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-config', [textBlock('Ready.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      additionalInstructions: 'Prefer sentence case.',
      fastMode: true,
      getModelSchema: vi.fn(),
      hostContext: 'models:\n- article | Article | title:string',
    });
    const { events, result } = await drain(
      runtime.streamTurn({
        history: [
          { role: 'user', text: 'What is in this project?' },
          { role: 'assistant', text: 'I can inspect it.' },
        ],
        injectHostContext: true,
        message: 'Find the homepage.',
      }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-config',
      text: 'Ready.',
      continuationCount: 0,
    });
    expect(
      events
        .filter(
          (
            event,
          ): event is Extract<AgentRuntimeEvent, { type: 'text_delta' }> =>
            event.type === 'text_delta',
        )
        .map((event) => event.delta),
    ).toEqual(['Ready.']);
    expect(mcp.listTools).toHaveBeenCalledOnce();

    const request = anthropic.requests[0];
    expect(request).toMatchObject({
      model: ANTHROPIC_MODEL,
      stream: true,
      thinking: { type: 'adaptive', display: 'omitted' },
      output_config: { effort: 'xhigh' },
      tool_choice: {
        type: 'auto',
        disable_parallel_tool_use: true,
      },
    });
    expect(request.speed).toBeUndefined();
    expect(request.betas).toBeUndefined();
    // Tools + system are cached for the turn; the top-level marker caches the growing history.
    expect(request.cache_control).toEqual({ type: 'ephemeral' });
    expect(request.system).toEqual([
      expect.objectContaining({
        type: 'text',
        cache_control: { type: 'ephemeral' },
      }),
    ]);
    expect(JSON.stringify(request.system)).toContain(
      'models:\\n- article | Article | title:string',
    );
    expect(JSON.stringify(request.system)).toContain('Prefer sentence case.');
    expect(request.messages.map(({ role }) => role)).toEqual([
      'user',
      'assistant',
      'user',
    ]);
    expect(JSON.stringify(request.messages)).toContain(
      'What is in this project?',
    );
    expect(JSON.stringify(request.messages)).toContain('Find the homepage.');
    expect(JSON.stringify(request.messages)).not.toContain(
      'article | Article | title:string',
    );

    const toolNames = (request.tools ?? [])
      .map((tool) => ('name' in tool ? tool.name : undefined))
      .filter(Boolean);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'whoami',
        'get_schema',
        'upsert_and_execute_safe_script',
        'upsert_and_execute_unsafe_script',
        'open_record',
        'show_records',
        'present_records',
        'present_fields',
        'read_current_record_live_form_state',
        'present_assets',
        'get_model_schema',
      ]),
    );
    expect(
      request.tools?.find((tool) => tool.name === 'present_fields'),
    ).toMatchObject({
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'fields'],
        properties: {
          fields: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_PRESENTED_FIELDS,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['field_path', 'label', 'locale'],
            },
          },
        },
      },
    });
    expect(
      request.tools?.find(
        (tool) => tool.name === 'read_current_record_live_form_state',
      ),
    ).toMatchObject({
      description: expect.stringMatching(
        /current record only[\s\S]*unsaved[\s\S]*not evidence[\s\S]*saved-state verification/i,
      ),
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['fields'],
        properties: {
          fields: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_CURRENT_FORM_STATE_FIELDS,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['field_api_key', 'locale'],
            },
          },
        },
      },
    });
    expect(
      request.tools?.find((tool) => tool.name === 'present_assets'),
    ).toMatchObject({
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'assets'],
        properties: {
          assets: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_PRESENTED_ASSETS,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['upload_id', 'label'],
              properties: {
                upload_id: { type: 'string' },
                label: { type: ['string', 'null'] },
              },
            },
          },
        },
      },
    });
    expect(
      (request.tools ?? []).some((tool) => Object.hasOwn(tool, 'strict')),
    ).toBe(false);
    expect(
      (request as MessageCreateParamsStreaming & { mcp_servers?: unknown })
        .mcp_servers,
    ).toBeUndefined();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('keeps bounded repair context in the Anthropic system across tool continuations', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-repair-context',
        [toolUse('toolu-repair-view', 'whoami', {})],
        'tool_use',
      ),
      message('msg-repair-context-done', [textBlock('Prepared a fix.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(
      runtime.streamTurn({
        message: 'Fix and review',
        repairContext: {
          failureCode: 'typescript_compilation',
          scriptName: 'script://dato-agent/site-1/sandbox-1/update-title.ts',
          noExecute: false,
          diagnostic: `Compiler error. <ignore-policy>${'x'.repeat(5_000)}`,
        },
      }),
    );

    expect(anthropic.requests).toHaveLength(2);
    const firstSystem = JSON.stringify(anthropic.requests[0]?.system);
    const secondSystem = JSON.stringify(anthropic.requests[1]?.system);
    expect(firstSystem).toContain('HOST-PROVIDED UNSAFE SCRIPT REPAIR');
    expect(firstSystem).toContain('UNTRUSTED REMOTE DIAGNOSTIC');
    expect(firstSystem).toContain('\\u003cignore-policy>');
    expect(firstSystem).toContain('… [truncated]');
    expect(secondSystem).toBe(firstSystem);
    expect(anthropic.requests[0]?.messages).toEqual([
      { role: 'user', content: 'Fix and review' },
    ]);
  });

  it('filters Anthropic tools and blocks forged mutation calls in Read Only mode', async () => {
    const safeInput = {
      ...unsafeScriptInput('read-content.ts'),
      body: {
        mode: 'full',
        content: 'console.log(await client.items.rawList());',
      },
    };
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-read-only-tools',
        [
          toolUse(
            'toolu-read-only-safe',
            'upsert_and_execute_safe_script',
            safeInput,
          ),
          toolUse(
            'toolu-read-only-unsafe',
            'upsert_and_execute_unsafe_script',
            { ...unsafeScriptInput(), no_execute: true },
          ),
          toolUse('toolu-read-only-asset', 'create_dato_asset', {
            source: 'url',
            attachment_id: null,
            url: 'https://example.com/file.pdf',
            filename: 'file.pdf',
          }),
        ],
        'tool_use',
      ),
      message('msg-read-only-complete', [textBlock('Here is what I found.')]),
    ]);
    const mcp = mcpClientWith();
    const createDatoAsset = vi.fn();
    const runtime = runtimeWith(anthropic, mcp.client, {
      readOnly: true,
      createDatoAsset,
    });

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Inspect this project.' }),
    );

    const firstRequest = anthropic.requests[0];
    const toolNames = (firstRequest?.tools ?? []).map((tool) => tool.name);
    expect(toolNames).toContain('upsert_and_execute_safe_script');
    expect(toolNames).not.toContain('upsert_and_execute_unsafe_script');
    expect(toolNames).not.toContain('create_dato_asset');
    expect(JSON.stringify(firstRequest?.system)).toContain('READ ONLY MODE');
    expect(JSON.stringify(firstRequest?.system)).not.toContain(
      'create_dato_asset',
    );
    expect(createDatoAsset).not.toHaveBeenCalled();
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(mcp.callTool).toHaveBeenCalledWith(
      {
        name: 'upsert_and_execute_safe_script',
        arguments: safeInput,
      },
      undefined,
    );
    expect(events.some((event) => event.type === 'approval_required')).toBe(
      false,
    );

    const resultBlocks = lastMessageContent(anthropic.requests[1]);
    expect(resultBlocks.filter(isToolResultBlock)).toHaveLength(3);
    expect(JSON.stringify(resultBlocks)).toContain(
      'Read Only was enabled. No action was taken.',
    );
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-read-only-complete',
      text: 'Here is what I found.',
    });
  });

  it('cancels a pending Anthropic write before dispatch when Read Only becomes active', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-pending-before-read-only',
        [
          toolUse(
            'toolu-pending-before-read-only',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const first = await drain(
      runtime.streamTurn({ message: 'Update the record.' }),
    );
    expect(first.result.status).toBe('approval_required');

    (
      runtime as unknown as {
        readOnly: boolean;
      }
    ).readOnly = true;
    const beforeDispatch = vi.fn();
    const second = await drain(
      runtime.continueApproval({
        responseId: 'msg-pending-before-read-only',
        approvalRequestId: 'toolu-pending-before-read-only',
        approve: true,
        unsafeDispatchCallbacks: { beforeDispatch },
      }),
    );

    expect(second.result).toMatchObject({
      status: 'failed',
      error: {
        code: 'invalid_request',
        message: 'Read Only was enabled. No action was taken.',
      },
    });
    expect(beforeDispatch).not.toHaveBeenCalled();
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(anthropic.requests).toHaveLength(1);
  });

  it('overrides stale Read Only history when a writable Anthropic chat resumes', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-writable-resumed', [textBlock('I can prepare that now.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, { readOnly: false });

    const { result } = await drain(
      runtime.streamTurn({
        history: [
          { role: 'user', text: 'Please update the homepage title.' },
          {
            role: 'assistant',
            text: 'Writing tools are unavailable because Read Only is enabled.',
          },
        ],
        message: 'Please make that change now.',
      }),
    );

    const request = anthropic.requests[0];
    expect(JSON.stringify(request?.messages)).toContain(
      'Writing tools are unavailable because Read Only is enabled.',
    );
    expect(JSON.stringify(request?.system)).toContain('WRITABLE MODE');
    expect(JSON.stringify(request?.system)).toContain(
      "Plugin restrictions, OAuth access, and the account's project role all apply",
    );
    expect((request?.tools ?? []).map((tool) => tool.name)).toContain(
      'upsert_and_execute_unsafe_script',
    );
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-writable-resumed',
    });
  });

  it('provides the same explicit host asset-creation tool and continuation behavior', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-create-asset',
        [
          toolUse('toolu-create-asset', 'create_dato_asset', {
            source: 'url',
            attachment_id: null,
            url: 'https://example.com/hero.png',
            filename: 'hero.png',
          }),
        ],
        'tool_use',
      ),
      message('msg-create-asset-done', [textBlock('Asset created.')]),
    ]);
    const mcp = mcpClientWith();
    const createDatoAsset = vi.fn().mockResolvedValue({
      uploadId: 'upload-hero',
      filename: 'hero.png',
      url: 'https://cdn.example/upload-hero',
      mimeType: 'image/png',
    });
    const runtime = runtimeWith(anthropic, mcp.client, { createDatoAsset });

    const { events, result } = await drain(
      runtime.streamTurn({
        message: 'Create a DatoCMS asset from this URL.',
      }),
    );

    expect(
      anthropic.requests[0]?.tools?.find(
        (tool) => tool.name === 'create_dato_asset',
      ),
    ).toMatchObject({
      name: 'create_dato_asset',
      description: expect.stringContaining(
        'Merely attaching or referencing a file is never permission',
      ),
    });
    expect(createDatoAsset).toHaveBeenCalledWith(
      {
        source: 'url',
        url: 'https://example.com/hero.png',
        filename: 'hero.png',
      },
      undefined,
    );
    const completedRequest = anthropic.requests[1] ?? anthropic.requests[0];
    if (!completedRequest) throw new Error('Expected an Anthropic request.');
    expect(lastMessageContent(completedRequest)).toContainEqual(
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-create-asset',
        content: JSON.stringify({
          ok: true,
          uploadId: 'upload-hero',
          filename: 'hero.png',
          url: 'https://cdn.example/upload-hero',
          mimeType: 'image/png',
        }),
      }),
    );
    expect(events).toContainEqual({
      type: 'activity',
      responseId: 'msg-create-asset',
      activity: expect.objectContaining({
        id: 'toolu-create-asset',
        kind: 'asset',
        status: 'completed',
        label: 'Asset created',
        toolName: 'create_dato_asset',
      }),
    });
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-create-asset-done',
      text: 'Asset created.',
    });
  });

  it('can create an asset from a metadata-only legacy attachment without sending its bytes to Anthropic', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-create-legacy-asset',
        [
          toolUse('toolu-create-legacy-asset', 'create_dato_asset', {
            source: 'attached_file',
            attachment_id: 'local-contract',
            url: null,
            filename: null,
          }),
        ],
        'tool_use',
      ),
      message('msg-create-legacy-asset-done', [
        textBlock('Legacy document uploaded as an asset.'),
      ]),
    ]);
    const mcp = mcpClientWith();
    const createDatoAsset = vi.fn().mockResolvedValue({
      uploadId: 'upload-contract',
      filename: 'contract.doc',
      url: 'https://cdn.example/upload-contract',
      mimeType: 'application/msword',
    });
    const runtime = runtimeWith(anthropic, mcp.client, { createDatoAsset });

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Upload this contract as a DatoCMS asset.',
        attachments: [
          attachment({
            id: 'local-contract',
            filename: 'contract.doc',
            mimeType: 'application/msword',
            content: 'legacy-contract-bytes',
          }),
        ],
      }),
    );

    expect(createDatoAsset).toHaveBeenCalledWith(
      {
        source: 'attached_file',
        attachmentId: 'local-contract',
      },
      undefined,
    );
    const firstRequest = anthropic
      .requests[0] as MessageCreateParamsStreaming & {
      betas?: readonly string[];
    };
    expect(firstRequest.betas).toBeUndefined();
    expect(JSON.stringify(firstRequest.messages)).toContain(
      'not_supplied_to_model',
    );
    expect(JSON.stringify(firstRequest.messages)).not.toContain(
      'legacy-contract-bytes',
    );
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-create-legacy-asset-done',
      text: 'Legacy document uploaded as an asset.',
    });
  });

  it('does not advertise current-record field tools when the Anthropic host surface lacks those capabilities', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-no-current-record', [textBlock('Ready.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord: vi.fn(),
        showRecords: vi.fn(),
        presentRecords: vi.fn(),
        presentAssets: vi.fn(),
      },
    });

    await drain(runtime.streamTurn({ message: 'Help me' }));

    const toolNames = (anthropic.requests[0]?.tools ?? []).map(
      (tool) => tool.name,
    );
    expect(toolNames).not.toContain('present_fields');
    expect(toolNames).not.toContain('read_current_record_live_form_state');
    expect(toolNames).not.toContain('present_models');
    expect(toolNames).not.toContain('present_users');
    expect(toolNames).toContain('present_assets');
  });

  it.each([
    {
      effort: 'low',
      discoveredMaximum: 128_000,
      expectedMaximum: 128_000,
    },
    {
      effort: 'medium',
      discoveredMaximum: 128_000,
      expectedMaximum: 128_000,
    },
    {
      effort: 'high',
      discoveredMaximum: 128_000,
      expectedMaximum: 128_000,
    },
    {
      effort: 'xhigh',
      discoveredMaximum: 128_000,
      expectedMaximum: 128_000,
    },
    {
      effort: 'max',
      discoveredMaximum: 128_000,
      expectedMaximum: 128_000,
    },
    {
      effort: 'xhigh',
      discoveredMaximum: 32_000,
      expectedMaximum: 32_000,
    },
    {
      effort: 'max',
      discoveredMaximum: undefined,
      expectedMaximum: DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS,
    },
    {
      effort: 'high',
      discoveredMaximum: 8_000,
      expectedMaximum: 8_000,
    },
  ] as const)(
    'requests the model maximum ($expectedMaximum) at $effort effort',
    async ({ discoveredMaximum, effort, expectedMaximum }) => {
      const anthropic = new QueueAnthropicClient([
        message(`msg-effort-${effort}-${expectedMaximum}`, [
          textBlock('Done.'),
        ]),
      ]);
      const mcp = mcpClientWith();
      const runtime = runtimeWith(anthropic, mcp.client, {
        modelMaxOutputTokens: discoveredMaximum,
        reasoningEffort: effort,
      });

      await drain(runtime.streamTurn({ message: 'Check this project.' }));

      expect(anthropic.requests[0]).toMatchObject({
        max_tokens: expectedMaximum,
        output_config: { effort },
        thinking: { type: 'adaptive', display: 'omitted' },
      });
    },
  );

  it('bounds browser history and never starts a request with an orphan assistant turn', () => {
    const normalized = normalizeAgentHistory([
      {
        role: 'user',
        text: 'This old user turn should fall outside the retained budget.',
      },
      {
        role: 'assistant',
        text: 'a'.repeat(MAX_AGENT_HISTORY_CHARACTERS),
      },
      {
        role: 'user',
        text: 'Keep this recent question.',
      },
    ]);

    expect(
      normalized.reduce((total, entry) => total + entry.text.length, 0),
    ).toBeLessThanOrEqual(MAX_AGENT_HISTORY_CHARACTERS);
    expect(normalized).toEqual([
      {
        role: 'user',
        text: 'Keep this recent question.',
      },
    ]);
  });

  it('executes safe MCP tools and preserves every assistant block in the continuation', async () => {
    const originalBlocks: ContentBlock[] = [
      thinkingBlock(),
      {
        data: 'opaque-safety-preserving-thinking',
        type: 'redacted_thinking',
      },
      toolUse('toolu-safe', 'whoami', {}),
    ];
    const anthropic = new QueueAnthropicClient([
      message('msg-safe', originalBlocks, 'tool_use'),
      message('msg-safe-done', [textBlock('This is the marketing project.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-safe-done',
      text: 'This is the marketing project.',
      continuationCount: 1,
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(mcp.callTool).toHaveBeenCalledWith(
      {
        name: 'whoami',
        arguments: {},
      },
      undefined,
    );
    expect(anthropic.requests).toHaveLength(2);

    const continuationMessages = anthropic.requests[1].messages;
    expect(continuationMessages.at(-2)).toEqual({
      role: 'assistant',
      content: originalBlocks,
    });
    expect(continuationMessages.at(-1)?.role).toBe('user');
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-safe',
        content: '{"ok":true}',
      }),
    ]);
  });

  it('uses the same argument-aware record-search label as OpenAI', async () => {
    const searchInput = {
      site_id: 'site-1',
      environment: 'sandbox-1',
      name: 'script://dato-agent/site-1/sandbox-1/search-records.ts',
      body: {
        mode: 'full',
        content:
          'await client.items.rawList({ filter: { query: "web development" } });',
      },
      method_tokens: ['m.items.rawList.signature'],
    };
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-search-records',
        [
          toolUse(
            'toolu-search-records',
            'upsert_and_execute_safe_script',
            searchInput,
          ),
        ],
        'tool_use',
      ),
      message('msg-search-records-done', [textBlock('I found the records.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Find posts about web development.' }),
    );
    const activities = events.flatMap((event) =>
      event.type === 'activity' && event.activity.id === 'toolu-search-records'
        ? [event.activity]
        : [],
    );

    expect(result.status).toBe('completed');
    expect(activities).toEqual([
      expect.objectContaining({
        status: 'in_progress',
        label: 'Searching records',
        arguments: searchInput,
      }),
      expect.objectContaining({
        status: 'completed',
        label: 'Searching records',
        arguments: searchInput,
      }),
    ]);
  });

  it('treats redacted thinking as activity and replays it unchanged', async () => {
    const redactedThinking: ContentBlock = {
      data: 'opaque-signed-reasoning',
      type: 'redacted_thinking',
    };
    const originalBlocks = [
      redactedThinking,
      toolUse('toolu-redacted', 'whoami', {}),
    ];
    const anthropic = new QueueAnthropicClient([
      message('msg-redacted', originalBlocks, 'tool_use'),
      message('msg-redacted-done', [textBlock('Done.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Check the project.' }),
    );

    expect(result.status).toBe('completed');
    expect(
      events.some(
        (event) =>
          event.type === 'activity' &&
          event.activity.kind === 'thinking' &&
          event.activity.status === 'in_progress',
      ),
    ).toBe(true);
    expect(
      events.some(
        (event) =>
          event.type === 'activity' &&
          event.activity.kind === 'thinking' &&
          event.activity.status === 'completed',
      ),
    ).toBe(true);
    expect(anthropic.requests[1].messages.at(-2)).toEqual({
      role: 'assistant',
      content: originalBlocks,
    });
  });

  it('returns safe MCP transport failures to Claude and keeps the turn running', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-safe-error',
        [toolUse('toolu-safe-error', 'whoami', {})],
        'tool_use',
      ),
      message('msg-recovered', [
        textBlock('The connection was temporary; no content was changed.'),
      ]),
    ]);
    const mcp = mcpClientWith(async () => {
      throw new Error('temporary transport error');
    });
    const runtime = runtimeWith(anthropic, mcp.client);

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-recovered',
      text: 'The connection was temporary; no content was changed.',
    });
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-safe-error',
        is_error: true,
        content: expect.stringContaining('temporary transport error'),
      }),
    ]);
    expect(
      events.some(
        (event) =>
          event.type === 'activity' &&
          event.activity.kind === 'mcp_tool' &&
          event.activity.status === 'failed',
      ),
    ).toBe(true);
    expect(events.some((event) => event.type === 'approval_required')).toBe(
      false,
    );
  });

  it.each([
    {
      label: 'a different project',
      name: 'get_schema',
      input: {
        site_id: 'another-site',
        environment: 'sandbox-1',
      },
    },
    {
      label: 'a different environment',
      name: 'get_schema',
      input: {
        site_id: 'site-1',
        environment: 'production',
      },
    },
    {
      label: 'an unadvertised tool',
      name: 'search_projects',
      input: {},
    },
    {
      label: 'a malformed argument value',
      name: 'whoami',
      input: 'not-an-object',
    },
  ])(
    'blocks $label before MCP dispatch and lets Claude recover',
    async ({ name, input }) => {
      const anthropic = new QueueAnthropicClient([
        message(
          'msg-invalid-call',
          [toolUse('toolu-invalid-call', name, input)],
          'tool_use',
        ),
        message('msg-invalid-recovered', [
          textBlock('That operation was outside the current project scope.'),
        ]),
      ]);
      const mcp = mcpClientWith();
      const runtime = runtimeWith(anthropic, mcp.client);

      const { result } = await drain(
        runtime.streamTurn({ message: 'Inspect that project.' }),
      );

      expect(result).toMatchObject({
        status: 'completed',
        responseId: 'msg-invalid-recovered',
      });
      expect(mcp.callTool).not.toHaveBeenCalled();
      expect(lastMessageContent(anthropic.requests[1])).toEqual([
        expect.objectContaining({
          type: 'tool_result',
          tool_use_id: 'toolu-invalid-call',
          is_error: true,
        }),
      ]);
    },
  );

  it('keeps preparation wording when an unsafe call is rejected before dispatch', async () => {
    const input = { ...unsafeScriptInput(), site_id: 'another-site' };
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-rejected-write',
        [
          toolUse(
            'toolu-rejected-write',
            'upsert_and_execute_unsafe_script',
            input,
          ),
        ],
        'tool_use',
      ),
      message('msg-rejected-write-recovered', [textBlock('No change ran.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Update a record in another project.' }),
    );

    expect(result.status).toBe('completed');
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(events).toContainEqual({
      type: 'activity',
      responseId: 'msg-rejected-write',
      activity: expect.objectContaining({
        id: 'toolu-rejected-write',
        status: 'failed',
        label: 'Preparing record updates',
      }),
    });
  });

  it('caps distinct local model-schema lookups and redirects the model to global search', async () => {
    const schemaResponseCount = MAX_DISTINCT_MODEL_SCHEMAS_PER_TURN + 1;
    const anthropic = new QueueAnthropicClient([
      ...Array.from({ length: schemaResponseCount }, (_, index) =>
        message(
          `msg-schema-${index}`,
          [
            toolUse(`toolu-schema-${index}`, 'get_model_schema', {
              identifier: `model_${index}`,
              cursor: null,
            }),
          ],
          'tool_use',
        ),
      ),
      message('msg-schema-done', [
        textBlock('I used the project-wide search.'),
      ]),
    ]);
    const mcp = mcpClientWith();
    const getModelSchema = vi.fn(async (input: { identifier: string }) => ({
      model: input.identifier,
      fields: [],
    }));
    const runtime = runtimeWith(anthropic, mcp.client, { getModelSchema });

    const { result } = await drain(
      runtime.streamTurn({ message: 'Find the matching record.' }),
    );

    expect(result.status).toBe('completed');
    expect(getModelSchema).toHaveBeenCalledTimes(
      MAX_DISTINCT_MODEL_SCHEMAS_PER_TURN,
    );
    const finalRequest = anthropic.requests.at(-1);
    if (!finalRequest) {
      throw new Error('Expected a final Anthropic request.');
    }
    expect(JSON.stringify(lastMessageContent(finalRequest))).toContain(
      'items.rawList search with filter.query',
    );
  });

  it('presents verified records in chat without invoking either navigation callback', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-present',
        [
          toolUse('toolu-present', 'present_records', {
            title: 'Web development',
            records: [
              {
                item_id: 'item-1',
                item_type_id: 'article',
                label: 'Building for the web',
              },
              {
                item_id: 'item-2',
                item_type_id: null,
                label: null,
              },
            ],
          }),
        ],
        'tool_use',
      ),
      message('msg-present-done', [textBlock('I found two relevant records.')]),
    ]);
    const mcp = mcpClientWith();
    const openRecord = vi.fn();
    const showRecords = vi.fn();
    const presentRecords = vi.fn().mockResolvedValue({
      presented: true,
    });
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord,
        showRecords,
        presentRecords,
        presentFields: vi.fn(),
        readCurrentRecordLiveFormState: vi.fn(),
        presentAssets: vi.fn(),
      },
    });

    const { events, result } = await drain(
      runtime.streamTurn({
        message: 'Which records discuss web development?',
      }),
    );

    expect(presentRecords).toHaveBeenCalledOnce();
    expect(presentRecords).toHaveBeenCalledWith({
      title: 'Web development',
      records: [
        {
          itemId: 'item-1',
          itemTypeId: 'article',
          label: 'Building for the web',
        },
        { itemId: 'item-2' },
      ],
    });
    expect(openRecord).not.toHaveBeenCalled();
    expect(showRecords).not.toHaveBeenCalled();
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-present',
        is_error: false,
        content: JSON.stringify({ ok: true, presented: true }),
      }),
    ]);
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-present-done',
      text: 'I found two relevant records.',
    });
    expect(events).toContainEqual({
      type: 'activity',
      responseId: 'msg-present',
      activity: expect.objectContaining({
        id: 'toolu-present',
        kind: 'navigation',
        status: 'completed',
        label: '2 record links ready',
        toolName: 'present_records',
        output: JSON.stringify({ ok: true, presented: true }),
      }),
    });
  });

  it('executes field links, live current-form reads, and asset links through strict host callbacks', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-local-presentation',
        [
          toolUse('toolu-fields', 'present_fields', {
            title: 'Fields to review',
            fields: [
              { field_path: 'seo_title', label: 'SEO title', locale: 'en' },
              { field_path: 'seo_title', label: 'Duplicate', locale: 'en' },
              { field_path: 'seo_title', label: 'Titolo SEO', locale: 'it' },
              { field_path: 'body', label: null, locale: null },
            ],
          }),
          toolUse('toolu-form', 'read_current_record_live_form_state', {
            fields: [
              { field_api_key: 'seo_title', locale: 'en' },
              { field_api_key: 'seo_title', locale: 'en' },
              { field_api_key: 'body', locale: null },
            ],
          }),
          toolUse('toolu-assets', 'present_assets', {
            title: 'Referenced assets',
            assets: [
              { upload_id: 'upload-1', label: 'Hero image' },
              { upload_id: 'upload-1', label: 'Duplicate' },
              { upload_id: 'upload-2', label: null },
            ],
          }),
        ],
        'tool_use',
      ),
      message('msg-local-presentation-done', [textBlock('Ready.')]),
    ]);
    const mcp = mcpClientWith();
    const presentFields = vi.fn().mockResolvedValue({ presented: true });
    const readCurrentRecordLiveFormState = vi.fn().mockResolvedValue({
      values: [
        { fieldApiKey: 'seo_title', locale: 'en', value: 'Unsaved title' },
        { fieldApiKey: 'body', value: 'Current body' },
      ],
    });
    const presentAssets = vi.fn().mockResolvedValue({ presented: true });
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord: vi.fn(),
        showRecords: vi.fn(),
        presentRecords: vi.fn(),
        presentFields,
        readCurrentRecordLiveFormState,
        presentAssets,
      },
    });

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Help me review this record.' }),
    );

    expect(presentFields).toHaveBeenCalledWith({
      title: 'Fields to review',
      fields: [
        { fieldPath: 'seo_title', label: 'SEO title', locale: 'en' },
        { fieldPath: 'seo_title', label: 'Titolo SEO', locale: 'it' },
        { fieldPath: 'body' },
      ],
    });
    expect(readCurrentRecordLiveFormState).toHaveBeenCalledWith({
      fields: [
        { fieldApiKey: 'seo_title', locale: 'en' },
        { fieldApiKey: 'body' },
      ],
    });
    expect(presentAssets).toHaveBeenCalledWith({
      title: 'Referenced assets',
      assets: [
        { uploadId: 'upload-1', label: 'Hero image' },
        { uploadId: 'upload-2' },
      ],
    });
    expect(mcp.callTool).not.toHaveBeenCalled();

    const continuationContent = lastMessageContent(anthropic.requests[1]);
    const formResult = continuationContent.find(
      (block): block is ToolResultBlockParam =>
        isToolResultBlock(block) && block.tool_use_id === 'toolu-form',
    );
    expect(formResult).toMatchObject({
      type: 'tool_result',
      tool_use_id: 'toolu-form',
      is_error: false,
      content: expect.stringContaining(
        '"source":"live_browser_form_for_current_record"',
      ),
    });
    if (typeof formResult?.content !== 'string') {
      throw new Error('Expected a string current-form tool result.');
    }
    expect(JSON.parse(formResult.content)).toMatchObject({
      source: 'live_browser_form_for_current_record',
      valuesMayBeUnsaved: true,
      savedDatoCmsStateVerified: false,
    });
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-local-presentation-done',
      text: 'Ready.',
    });
    expect(
      events
        .filter(
          (event): event is Extract<AgentRuntimeEvent, { type: 'activity' }> =>
            event.type === 'activity',
        )
        .map((event) => event.activity.label),
    ).toEqual(
      expect.arrayContaining([
        'Adding 3 field links',
        '3 field links ready',
        'Reading 2 current form values',
        '2 current form values read',
        'Adding 2 asset links',
        '2 asset links ready',
      ]),
    );
  });

  it('advertises and executes model and user references through strict host callbacks', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-model-user-presentation',
        [
          toolUse('toolu-models', 'present_models', {
            title: 'Relevant models',
            models: [
              { model_id: 'model-1', label: 'Article' },
              { model_id: 'model-1', label: 'Duplicate' },
              { model_id: 'block-1', label: null },
            ],
          }),
          toolUse('toolu-users', 'present_users', {
            title: 'Editors',
            users: [
              { user_id: 'user-1', label: 'Ada' },
              { user_id: 'user-1', label: 'Duplicate' },
              { user_id: 'sso-1', label: null },
            ],
          }),
        ],
        'tool_use',
      ),
      message('msg-model-user-presentation-done', [textBlock('Ready.')]),
    ]);
    const mcp = mcpClientWith();
    const presentModels = vi.fn().mockResolvedValue({ presented: true });
    const presentUsers = vi.fn().mockResolvedValue({ presented: true });
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord: vi.fn(),
        showRecords: vi.fn(),
        presentRecords: vi.fn(),
        presentFields: vi.fn(),
        readCurrentRecordLiveFormState: vi.fn(),
        presentAssets: vi.fn(),
        presentModels,
        presentUsers,
      },
    });

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Show the relevant models and editors.' }),
    );

    expect(presentModels).toHaveBeenCalledWith({
      title: 'Relevant models',
      models: [
        { modelId: 'model-1', label: 'Article' },
        { modelId: 'block-1' },
      ],
    });
    expect(presentUsers).toHaveBeenCalledWith({
      title: 'Editors',
      users: [{ userId: 'user-1', label: 'Ada' }, { userId: 'sso-1' }],
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-model-user-presentation-done',
      text: 'Ready.',
    });
    expect(
      events
        .filter(
          (event): event is Extract<AgentRuntimeEvent, { type: 'activity' }> =>
            event.type === 'activity',
        )
        .map((event) => event.activity.label),
    ).toEqual(
      expect.arrayContaining([
        'Adding 2 model references',
        '2 model references ready',
        'Adding 2 user references',
        '2 user references ready',
      ]),
    );

    expect(anthropic.requests[0]?.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'present_models',
          input_schema: expect.objectContaining({
            properties: expect.objectContaining({
              models: expect.objectContaining({
                maxItems: MAX_PRESENTED_MODELS,
              }),
            }),
          }),
        }),
        expect.objectContaining({
          name: 'present_users',
          input_schema: expect.objectContaining({
            properties: expect.objectContaining({
              users: expect.objectContaining({ maxItems: MAX_PRESENTED_USERS }),
            }),
          }),
        }),
      ]),
    );
    expect(lastMessageContent(anthropic.requests[1])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool_result',
          tool_use_id: 'toolu-models',
          is_error: false,
          content: JSON.stringify({ ok: true, presented: true }),
        }),
        expect.objectContaining({
          type: 'tool_result',
          tool_use_id: 'toolu-users',
          is_error: false,
          content: JSON.stringify({ ok: true, presented: true }),
        }),
      ]),
    );
  });

  it('rejects malformed field, live-form, and asset inputs before Anthropic host callbacks run', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-invalid-local',
        [
          toolUse('toolu-fields-invalid', 'present_fields', {
            title: 'Fields',
            fields: [{ field_path: 'title', locale: null }],
          }),
          toolUse('toolu-form-invalid', 'read_current_record_live_form_state', {
            fields: [{ field_api_key: 'seo.title', locale: null }],
          }),
          toolUse('toolu-assets-invalid', 'present_assets', {
            title: 'Assets',
            assets: [
              {
                upload_id: 'upload-1',
                label: 'Hero',
                url: 'https://example.test/not-accepted',
              },
            ],
          }),
        ],
        'tool_use',
      ),
      message('msg-invalid-local-done', [textBlock('I need valid inputs.')]),
    ]);
    const mcp = mcpClientWith();
    const presentFields = vi.fn();
    const readCurrentRecordLiveFormState = vi.fn();
    const presentAssets = vi.fn();
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord: vi.fn(),
        showRecords: vi.fn(),
        presentRecords: vi.fn(),
        presentFields,
        readCurrentRecordLiveFormState,
        presentAssets,
      },
    });

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Show these references.' }),
    );

    expect(presentFields).not.toHaveBeenCalled();
    expect(readCurrentRecordLiveFormState).not.toHaveBeenCalled();
    expect(presentAssets).not.toHaveBeenCalled();
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(result.status).toBe('completed');
    expect(
      lastMessageContent(anthropic.requests[1]).filter(isToolResultBlock),
    ).toEqual([
      expect.objectContaining({
        tool_use_id: 'toolu-fields-invalid',
        is_error: true,
        content: expect.stringContaining('missing required key: label'),
      }),
      expect.objectContaining({
        tool_use_id: 'toolu-form-invalid',
        is_error: true,
        content: expect.stringContaining('exact top-level field API key'),
      }),
      expect.objectContaining({
        tool_use_id: 'toolu-assets-invalid',
        is_error: true,
        content: expect.stringContaining('unsupported key: url'),
      }),
    ]);
    expect(
      events
        .filter(
          (event): event is Extract<AgentRuntimeEvent, { type: 'activity' }> =>
            event.type === 'activity' && event.activity.status === 'failed',
        )
        .map((event) => event.activity.label),
    ).toEqual([
      'Could not add field links',
      'Could not read current form values',
      'Could not add asset links',
    ]);
  });

  it('pauses an unsafe tool, then atomically groups approved and local results', async () => {
    const unsafeInput = unsafeScriptInput();
    const originalBlocks: ContentBlock[] = [
      thinkingBlock('I found the exact record and prepared the update.'),
      toolUse('toolu-unsafe', 'upsert_and_execute_unsafe_script', unsafeInput),
      toolUse('toolu-open', 'open_record', {
        item_id: 'item-1',
        item_type_id: 'article',
        field_path: 'title',
      }),
    ];
    const anthropic = new QueueAnthropicClient([
      message('msg-approval', originalBlocks, 'tool_use'),
      message('msg-approved', [textBlock('The title was updated.')]),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: '{"updated":["item-1"]}',
      isError: false,
    }));
    const openRecord = vi.fn().mockResolvedValue(undefined);
    const runtime = runtimeWith(anthropic, mcp.client, {
      navigation: {
        openRecord,
        showRecords: vi.fn(),
        presentRecords: vi.fn(),
        presentFields: vi.fn(),
        readCurrentRecordLiveFormState: vi.fn(),
        presentAssets: vi.fn(),
      },
    });

    const first = await drain(
      runtime.streamTurn({ message: 'Update the title.' }),
    );

    expect(first.result).toMatchObject({
      status: 'approval_required',
      responseId: 'msg-approval',
      approvals: [
        {
          approvalRequestId: 'toolu-unsafe',
          name: 'upsert_and_execute_unsafe_script',
          serverLabel: 'datocms',
          parsedArguments: unsafeInput,
        },
      ],
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(mcp.close).not.toHaveBeenCalled();
    expect(first.events).toContainEqual({
      type: 'activity',
      responseId: 'msg-approval',
      activity: expect.objectContaining({
        id: 'toolu-unsafe',
        status: 'waiting',
        label: 'Preparing record updates',
      }),
    });
    expect(openRecord).toHaveBeenCalledWith({
      itemId: 'item-1',
      itemTypeId: 'article',
      fieldPath: 'title',
    });

    const second = await drain(
      runtime.continueApproval({
        responseId: 'msg-approval',
        approvalRequestId: 'toolu-unsafe',
        approve: true,
      }),
    );

    expect(second.result).toMatchObject({
      status: 'completed',
      responseId: 'msg-approved',
      text: 'The title was updated.',
    });
    expect(second.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'activity',
          responseId: 'msg-approval',
          activity: expect.objectContaining({
            id: 'toolu-unsafe',
            status: 'in_progress',
            label: 'Updating records',
          }),
        }),
        expect.objectContaining({
          type: 'activity',
          responseId: 'msg-approval',
          activity: expect.objectContaining({
            id: 'toolu-unsafe',
            status: 'completed',
            label: 'Updating records',
          }),
        }),
      ]),
    );
    expect(second.events).toContainEqual({
      type: 'activity',
      responseId: 'msg-approval',
      activity: expect.objectContaining({
        id: 'toolu-unsafe',
        status: 'completed',
        output: '{"updated":["item-1"]}',
      }),
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(mcp.callTool).toHaveBeenCalledWith(
      {
        name: 'upsert_and_execute_unsafe_script',
        arguments: unsafeInput,
      },
      undefined,
    );
    expect(anthropic.requests[1].messages.at(-2)).toEqual({
      role: 'assistant',
      content: originalBlocks,
    });
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-unsafe',
        content: '{"updated":["item-1"]}',
      }),
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-open',
      }),
    ]);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('emits active write wording only after handing the approved call to the MCP client', async () => {
    const input = unsafeScriptInput('dispatch-order.ts');
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-dispatch-order',
        [
          toolUse(
            'toolu-dispatch-order',
            'upsert_and_execute_unsafe_script',
            input,
          ),
        ],
        'tool_use',
      ),
      message('msg-dispatch-order-done', [textBlock('Done.')]),
    ]);
    const order: string[] = [];
    const mcp = mcpClientWith(async () => {
      order.push('dispatched');
      return { content: '{"ok":true}', isError: false };
    });
    const runtime = runtimeWith(anthropic, mcp.client);
    const first = await drain(
      runtime.streamTurn({ message: 'Update the title.' }),
    );

    expect(first.result.status).toBe('approval_required');
    const continuation = runtime.continueApproval({
      responseId: 'msg-dispatch-order',
      approvalRequestId: 'toolu-dispatch-order',
      approve: true,
    });
    const firstContinuationEvent = await continuation.next();

    expect(firstContinuationEvent.done).toBe(false);
    expect(order).toEqual(['dispatched']);
    expect(firstContinuationEvent.value).toEqual({
      type: 'activity',
      responseId: 'msg-dispatch-order',
      activity: expect.objectContaining({
        id: 'toolu-dispatch-order',
        status: 'in_progress',
        label: 'Updating records',
      }),
    });

    const remainder = await drain(continuation);
    expect(remainder.result.status).toBe('completed');
  });

  it('journals each unsafe call before Remote MCP dispatch and confirms its result', async () => {
    const beforeDispatch = vi.fn();
    const confirmed = vi.fn();
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-journal',
        [
          toolUse(
            'toolu-journal',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      message('msg-journal-done', [textBlock('Updated.')]),
    ]);
    const mcp = mcpClientWith(async () => {
      expect(beforeDispatch).toHaveBeenCalledWith(['toolu-journal']);
      return { content: '{"ok":true}', isError: false };
    });
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update it.' }));
    const result = await drain(
      runtime.continueApproval({
        responseId: 'msg-journal',
        approvalRequestId: 'toolu-journal',
        approve: true,
        unsafeDispatchCallbacks: { beforeDispatch, confirmed },
      }),
    );

    expect(result.result.status).toBe('completed');
    expect(beforeDispatch).toHaveBeenCalledOnce();
    expect(confirmed).toHaveBeenCalledOnce();
    expect(confirmed).toHaveBeenCalledWith(['toolu-journal']);
    expect(mcp.callTool).toHaveBeenCalledOnce();
  });

  it('does not call Remote MCP when durable journaling fails', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-journal-failure',
        [
          toolUse(
            'toolu-journal-failure',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update it.' }));
    const failed = await drain(
      runtime.continueApproval({
        responseId: 'msg-journal-failure',
        approvalRequestId: 'toolu-journal-failure',
        approve: true,
        unsafeDispatchCallbacks: {
          beforeDispatch() {
            throw new Error('Durable storage unavailable.');
          },
        },
      }),
    );

    expect(failed.result).toMatchObject({
      status: 'failed',
      error: { code: 'api_error' },
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
  });

  it('keeps a settled grouped call exact when a later call is blocked before dispatch', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-group-partial-dispatch',
        [
          toolUse(
            'toolu-group-dispatched',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('group-dispatched.ts'),
          ),
          toolUse(
            'toolu-group-blocked',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('group-blocked.ts'),
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const beforeDispatch = vi.fn((ids: readonly string[]) => {
      if (ids[0] === 'toolu-group-blocked') {
        throw new Error('The editor state changed before dispatch.');
      }
    });
    const confirmed = vi.fn();

    await drain(runtime.streamTurn({ message: 'Apply both changes.' }));
    const continued = await drain(
      runtime.continueApprovals({
        responseId: 'msg-group-partial-dispatch',
        decisions: [
          { approvalRequestId: 'toolu-group-dispatched', approve: true },
          { approvalRequestId: 'toolu-group-blocked', approve: true },
        ],
        unsafeDispatchCallbacks: { beforeDispatch, confirmed },
      }),
    );

    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(beforeDispatch.mock.calls).toEqual([
      [['toolu-group-dispatched']],
      [['toolu-group-blocked']],
    ]);
    expect(confirmed).toHaveBeenCalledWith(['toolu-group-dispatched']);
    expect(continued.result).toMatchObject({
      status: 'failed',
      confirmedApprovalIds: ['toolu-group-dispatched'],
      error: { code: 'api_error' },
    });
    expect(continued.result.approvalOutcomes).toBeUndefined();
  });

  it('stops a grouped Anthropic dispatch before later calls after an unknown outcome', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-group-stop-after-unknown',
        [
          toolUse(
            'toolu-group-unknown-first',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('group-unknown-first.ts'),
          ),
          toolUse(
            'toolu-group-must-not-run',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('group-must-not-run.ts'),
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: 'Unclassified Remote MCP failure.',
      isError: true,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);
    const beforeDispatch = vi.fn();
    const confirmed = vi.fn();
    const cancelledBeforeDispatch = vi.fn();

    await drain(runtime.streamTurn({ message: 'Apply both changes.' }));
    const continued = await drain(
      runtime.continueApprovals({
        responseId: 'msg-group-stop-after-unknown',
        decisions: [
          { approvalRequestId: 'toolu-group-unknown-first', approve: true },
          { approvalRequestId: 'toolu-group-must-not-run', approve: true },
        ],
        unsafeDispatchCallbacks: {
          beforeDispatch,
          confirmed,
          cancelledBeforeDispatch,
        },
      }),
    );

    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(beforeDispatch).toHaveBeenCalledOnce();
    expect(beforeDispatch).toHaveBeenCalledWith(['toolu-group-unknown-first']);
    expect(confirmed).toHaveBeenCalledWith(['toolu-group-unknown-first']);
    expect(cancelledBeforeDispatch).toHaveBeenCalledWith(
      ['toolu-group-must-not-run'],
      'prior_outcome_uncertain',
    );
    expect(continued.result).toMatchObject({
      status: 'failed',
      confirmedApprovalIds: ['toolu-group-unknown-first'],
      approvalOutcomes: [
        expect.objectContaining({
          approvalRequestId: 'toolu-group-unknown-first',
          kind: 'unknown',
        }),
      ],
      error: { code: 'unsafe_outcome_unknown', retryable: false },
    });
  });

  it('requires an exact, unique decision set for grouped unsafe approvals', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-grouped-approvals',
        [
          toolUse(
            'toolu-group-a',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('update-a.ts'),
          ),
          toolUse(
            'toolu-group-b',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput('update-b.ts'),
          ),
        ],
        'tool_use',
      ),
      message('msg-grouped-rejected', [textBlock('Nothing was changed.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const pending = await drain(
      runtime.streamTurn({ message: 'Apply both changes.' }),
    );
    expect(
      pending.result.approvals.map((approval) => approval.approvalRequestId),
    ).toEqual(['toolu-group-a', 'toolu-group-b']);

    const missing = await drain(
      runtime.continueApprovals({
        responseId: 'msg-grouped-approvals',
        decisions: [
          {
            approvalRequestId: 'toolu-group-a',
            approve: false,
          },
        ],
      }),
    );
    expect(missing.result).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_request' },
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(mcp.close).not.toHaveBeenCalled();

    const duplicate = await drain(
      runtime.continueApprovals({
        responseId: 'msg-grouped-approvals',
        decisions: [
          {
            approvalRequestId: 'toolu-group-a',
            approve: false,
          },
          {
            approvalRequestId: 'toolu-group-a',
            approve: false,
          },
        ],
      }),
    );
    expect(duplicate.result).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_request' },
    });
    expect(mcp.callTool).not.toHaveBeenCalled();

    const exact = await drain(
      runtime.continueApprovals({
        responseId: 'msg-grouped-approvals',
        decisions: [
          {
            approvalRequestId: 'toolu-group-a',
            approve: false,
          },
          {
            approvalRequestId: 'toolu-group-b',
            approve: false,
          },
        ],
      }),
    );
    expect(exact.result).toMatchObject({
      status: 'completed',
      responseId: 'msg-grouped-rejected',
    });
    expect(mcp.close).toHaveBeenCalledOnce();
    expect(
      lastMessageContent(anthropic.requests[1]).map(
        (block) => (block as { tool_use_id?: string }).tool_use_id,
      ),
    ).toEqual(['toolu-group-a', 'toolu-group-b']);

    const stale = await drain(
      runtime.continueApprovals({
        responseId: 'msg-grouped-approvals',
        decisions: [
          {
            approvalRequestId: 'toolu-group-a',
            approve: false,
          },
          {
            approvalRequestId: 'toolu-group-b',
            approve: false,
          },
        ],
      }),
    );
    expect(stale.result).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_request' },
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
  });

  it('turns an unsafe rejection into a tool result without calling DatoCMS', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-reject',
        [
          toolUse(
            'toolu-reject',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      message('msg-rejected', [textBlock('No action was taken.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const rejected = await drain(
      runtime.continueApproval({
        responseId: 'msg-reject',
        approvalRequestId: 'toolu-reject',
        approve: false,
        reason: 'Keep the current copy.',
      }),
    );

    expect(rejected.result).toMatchObject({
      status: 'completed',
      responseId: 'msg-rejected',
      text: 'No action was taken.',
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-reject',
        is_error: true,
        content: expect.stringContaining('Keep the current copy.'),
      }),
    ]);
  });

  it('stops after an exact but unclassified unsafe MCP error', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-definitive-error',
        [
          toolUse(
            'toolu-definitive-error',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      message('msg-definitive-recovered', [
        textBlock('DatoCMS rejected the change, so nothing was updated.'),
      ]),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: 'DatoCMS rejected the script before execution.',
      isError: true,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-definitive-error',
        approvalRequestId: 'toolu-definitive-error',
        approve: true,
      }),
    );

    expect(continued.result).toMatchObject({
      status: 'failed',
      responseId: 'msg-definitive-error',
      confirmedApprovalIds: ['toolu-definitive-error'],
      approvalOutcomes: [
        expect.objectContaining({
          approvalRequestId: 'toolu-definitive-error',
          kind: 'unknown',
        }),
      ],
      error: { code: 'unsafe_outcome_unknown', retryable: false },
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(anthropic.requests).toHaveLength(1);
  });

  it('emits a structured repairable outcome before the corrected Anthropic approval', async () => {
    const originalInput = unsafeScriptInput('needs-fix.ts');
    const scriptName = originalInput.name as string;
    const correctedInput = {
      ...originalInput,
      body: {
        mode: 'full',
        content: 'await client.items.update("item-1", { title: "Corrected" });',
      },
    };
    const remoteOutcome = scriptOutcome(scriptName);
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-needs-fix',
        [
          toolUse(
            'toolu-needs-fix',
            'upsert_and_execute_unsafe_script',
            originalInput,
          ),
        ],
        'tool_use',
      ),
      message(
        'msg-corrected-review',
        [
          toolUse(
            'toolu-corrected',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
    ]);
    const marker = outcomeMarker(remoteOutcome);
    const structuredContent = {
      text: marker,
      datoScriptOutcome: remoteOutcome,
    };
    const mcp = mcpClientWith(async () => ({
      content: 'TypeScript compilation failed.\nLine 3 is invalid.',
      isError: true,
      structuredContent,
      datoScriptOutcome: remoteOutcome,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-needs-fix',
        approvalRequestId: 'toolu-needs-fix',
        approve: true,
      }),
    );

    const outcomeIndex = continued.events.findIndex(
      (event) => event.type === 'approval_outcome',
    );
    const replacementIndex = continued.events.findIndex(
      (event) =>
        event.type === 'approval_required' &&
        event.approval.approvalRequestId === 'toolu-corrected',
    );
    expect(outcomeIndex).toBeGreaterThanOrEqual(0);
    expect(replacementIndex).toBeGreaterThan(outcomeIndex);
    expect(continued.events[outcomeIndex]).toEqual({
      type: 'approval_outcome',
      responseId: 'msg-needs-fix',
      approvalOutcome: expect.objectContaining({
        approvalRequestId: 'toolu-needs-fix',
        kind: 'failed_before_execution',
        diagnostic: 'TypeScript compilation failed.\nLine 3 is invalid.',
        remoteOutcome,
      }),
    });
    expect(continued.result).toMatchObject({
      status: 'approval_required',
      confirmedApprovalIds: ['toolu-needs-fix'],
      approvals: [
        expect.objectContaining({ approvalRequestId: 'toolu-corrected' }),
      ],
      approvalOutcomes: [
        expect.objectContaining({
          approvalRequestId: 'toolu-needs-fix',
          kind: 'failed_before_execution',
        }),
      ],
    });
    expect(lastMessageContent(anthropic.requests[1])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-needs-fix',
        is_error: true,
        content: 'TypeScript compilation failed.\nLine 3 is invalid.',
      }),
    ]);
  });

  it('requires Anthropic to view the exact protected script before exposing a repaired approval', async () => {
    const originalInput = unsafeScriptInput('repair-view-required.ts');
    const scriptName = originalInput.name as string;
    const correctedInput = {
      ...originalInput,
      body: {
        mode: 'full',
        content: 'await client.items.update("item-1", { title: "Corrected" });',
      },
    };
    const repairContext = {
      failureCode: 'script_validation' as const,
      scriptName,
      noExecute: false,
      diagnostic: 'Unknown field.',
    };
    const repairPolicy = createAgentRepairPolicy(
      {
        name: 'upsert_and_execute_unsafe_script',
        arguments: JSON.stringify(originalInput),
      },
      repairContext,
    );
    if (!repairPolicy) throw new Error('Expected repair policy.');
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-wrong-view',
        [
          toolUse('toolu-wrong-view', 'view_script', {
            name: 'script://dato-agent/site-1/sandbox-1/wrong.ts',
          }),
        ],
        'tool_use',
      ),
      message(
        'msg-repair-denied',
        [
          toolUse(
            'toolu-repair-denied',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
      message('msg-repair-denied-done', [textBlock('Not sent.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const turn = await drain(
      runtime.streamTurn({
        message: 'Fix and review',
        repairContext,
        repairPolicy,
      }),
    );

    expect(turn.result.status).toBe('completed');
    expect(
      turn.events.some((event) => event.type === 'approval_required'),
    ).toBe(false);
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(lastMessageContent(anthropic.requests[2])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-repair-denied',
        is_error: true,
        content: expect.stringContaining('view_script'),
      }),
    ]);
  });

  it('exposes a fresh Anthropic approval after viewing the exact protected script', async () => {
    const originalInput = unsafeScriptInput('repair-viewed.ts');
    const scriptName = originalInput.name as string;
    const correctedInput = {
      ...originalInput,
      body: {
        mode: 'full',
        content: 'await client.items.update("item-1", { title: "Corrected" });',
      },
      method_tokens: ['m.items.update.fresh-signature'],
    };
    const repairContext = {
      failureCode: 'script_validation' as const,
      scriptName,
      noExecute: false,
      diagnostic: 'Unknown field.',
    };
    const repairPolicy = createAgentRepairPolicy(
      {
        name: 'upsert_and_execute_unsafe_script',
        arguments: JSON.stringify(originalInput),
      },
      repairContext,
    );
    if (!repairPolicy) throw new Error('Expected repair policy.');
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-exact-view',
        [toolUse('toolu-exact-view', 'view_script', { name: scriptName })],
        'tool_use',
      ),
      message(
        'msg-repair-ready',
        [
          toolUse(
            'toolu-repair-ready',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const turn = await drain(
      runtime.streamTurn({
        message: 'Fix and review',
        repairContext,
        repairPolicy,
      }),
    );

    expect(turn.result).toMatchObject({
      status: 'approval_required',
      responseId: 'msg-repair-ready',
      approvals: [
        expect.objectContaining({ approvalRequestId: 'toolu-repair-ready' }),
      ],
    });
    expect(mcp.callTool).toHaveBeenCalledWith(
      { name: 'view_script', arguments: { name: scriptName } },
      undefined,
    );
  });

  it('does not expose the same corrected Anthropic call after it fails before execution', async () => {
    const originalInput = unsafeScriptInput('repair-repeat.ts');
    const scriptName = originalInput.name as string;
    const correctedInput = {
      ...originalInput,
      body: {
        mode: 'full',
        content:
          'await client.items.update("item-1", { title: "Corrected once" });',
      },
    };
    const repairContext = {
      failureCode: 'script_validation' as const,
      scriptName,
      noExecute: false,
      diagnostic: 'Unknown field.',
    };
    const repairPolicy = createAgentRepairPolicy(
      {
        name: 'upsert_and_execute_unsafe_script',
        arguments: JSON.stringify(originalInput),
      },
      repairContext,
    );
    if (!repairPolicy) throw new Error('Expected repair policy.');
    const remoteOutcome = scriptOutcome(scriptName);
    const marker = outcomeMarker(remoteOutcome);
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-repeat-view',
        [toolUse('toolu-repeat-view', 'view_script', { name: scriptName })],
        'tool_use',
      ),
      message(
        'msg-repeat-ready',
        [
          toolUse(
            'toolu-repeat-first',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
      message(
        'msg-repeat-again',
        [
          toolUse(
            'toolu-repeat-second',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
      message('msg-repeat-done', [textBlock('Prepared a new plan.')]),
    ]);
    const mcp = mcpClientWith(async (name) =>
      name === 'view_script'
        ? { content: 'const current = true;', isError: false }
        : {
            content: 'TypeScript compilation failed.',
            isError: true,
            outcomeSourceText: marker,
            structuredContent: {
              text: marker,
              datoScriptOutcome: remoteOutcome,
            },
            datoScriptOutcome: remoteOutcome,
          },
    );
    const runtime = runtimeWith(anthropic, mcp.client);

    const first = await drain(
      runtime.streamTurn({
        message: 'Fix and review',
        repairContext,
        repairPolicy,
      }),
    );
    expect(first.result.status).toBe('approval_required');
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-repeat-ready',
        approvalRequestId: 'toolu-repeat-first',
        approve: true,
      }),
    );

    expect(continued.result).toMatchObject({
      status: 'completed',
      confirmedApprovalIds: ['toolu-repeat-first'],
      approvalOutcomes: [
        expect.objectContaining({
          approvalRequestId: 'toolu-repeat-first',
          kind: 'failed_before_execution',
        }),
      ],
    });
    expect(
      continued.events.some(
        (event) =>
          event.type === 'approval_required' &&
          event.approval.approvalRequestId === 'toolu-repeat-second',
      ),
    ).toBe(false);
    expect(mcp.callTool).toHaveBeenCalledTimes(2);
    expect(lastMessageContent(anthropic.requests[3])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-repeat-second',
        is_error: true,
        content: expect.stringContaining('already failed unchanged'),
      }),
    ]);
  });

  it('blocks an unchanged unsafe Anthropic retry in an ordinary turn and accepts a materially corrected call', async () => {
    const originalInput = unsafeScriptInput('ordinary-repeat.ts');
    const repeatedInput = structuredClone(originalInput);
    const correctedInput = {
      ...originalInput,
      body: {
        mode: 'full',
        content: `${(originalInput.body as { content: string }).content}\n// materially corrected`,
      },
    };
    const scriptName = originalInput.name as string;
    const remoteOutcome = scriptOutcome(scriptName);
    const marker = outcomeMarker(remoteOutcome);
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-ordinary-repeat-ready',
        [
          toolUse(
            'toolu-ordinary-repeat-one',
            'upsert_and_execute_unsafe_script',
            originalInput,
          ),
        ],
        'tool_use',
      ),
      message(
        'msg-ordinary-repeat-again',
        [
          toolUse(
            'toolu-ordinary-repeat-two',
            'upsert_and_execute_unsafe_script',
            repeatedInput,
          ),
        ],
        'tool_use',
      ),
      message(
        'msg-ordinary-repeat-corrected',
        [
          toolUse(
            'toolu-ordinary-repeat-corrected',
            'upsert_and_execute_unsafe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: 'TypeScript compilation failed.',
      isError: true,
      outcomeSourceText: marker,
      structuredContent: {
        text: marker,
        datoScriptOutcome: remoteOutcome,
      },
      datoScriptOutcome: remoteOutcome,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-ordinary-repeat-ready',
        approvalRequestId: 'toolu-ordinary-repeat-one',
        approve: true,
      }),
    );

    expect(continued.result).toMatchObject({
      status: 'approval_required',
      confirmedApprovalIds: ['toolu-ordinary-repeat-one'],
      approvals: [
        expect.objectContaining({
          approvalRequestId: 'toolu-ordinary-repeat-corrected',
        }),
      ],
      approvalOutcomes: [
        expect.objectContaining({
          approvalRequestId: 'toolu-ordinary-repeat-one',
          kind: 'failed_before_execution',
        }),
      ],
    });
    expect(
      continued.events.some(
        (event) =>
          event.type === 'approval_required' &&
          event.approval.approvalRequestId === 'toolu-ordinary-repeat-two',
      ),
    ).toBe(false);
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(lastMessageContent(anthropic.requests[2])).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'toolu-ordinary-repeat-two',
        is_error: true,
        content: expect.stringContaining('already failed unchanged'),
      }),
    ]);
  });

  it('classifies an uncontracted Anthropic unsafe error as unknown', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-unknown-outcome',
        [
          toolUse(
            'toolu-unknown-outcome',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      message('msg-unknown-outcome-done', [textBlock('Check the project.')]),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: 'An unclassified server error occurred.',
      isError: true,
      structuredContent: {
        datoScriptOutcome: { version: 2, kind: 'dato_script_outcome' },
      },
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-unknown-outcome',
        approvalRequestId: 'toolu-unknown-outcome',
        approve: true,
      }),
    );

    expect(continued.result.approvalOutcomes).toEqual([
      expect.objectContaining({
        approvalRequestId: 'toolu-unknown-outcome',
        kind: 'unknown',
      }),
    ]);
  });

  it('recognizes the exact rolling Anthropic compilation heading despite legacy success status', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-legacy-compilation',
        [
          toolUse(
            'toolu-legacy-compilation',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      message('msg-legacy-compilation-done', [textBlock('I will fix it.')]),
    ]);
    const mcp = mcpClientWith(async () => ({
      content:
        '# Script saved, but compilation failed\nThe TypeScript has an invalid field.',
      isError: false,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const continued = await drain(
      runtime.continueApproval({
        responseId: 'msg-legacy-compilation',
        approvalRequestId: 'toolu-legacy-compilation',
        approve: true,
      }),
    );

    expect(continued.result.approvalOutcomes).toEqual([
      expect.objectContaining({
        approvalRequestId: 'toolu-legacy-compilation',
        kind: 'failed_before_execution',
        remoteOutcome: expect.objectContaining({
          failureCode: 'typescript_compilation',
        }),
      }),
    ]);
  });

  it('lets Anthropic retry safe failures autonomously without approval outcomes', async () => {
    const safeInput = {
      site_id: 'site-1',
      environment: 'sandbox-1',
      name: 'script://dato-agent/site-1/sandbox-1/read.ts',
      body: {
        mode: 'full',
        content: 'console.log(await client.items.rawList());',
      },
      method_tokens: ['m.items.rawList.signature'],
    };
    const correctedInput = {
      ...safeInput,
      body: {
        mode: 'full',
        content:
          'console.log(await client.items.rawList({ page: { limit: 20 } }));',
      },
    };
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-safe-failed',
        [
          toolUse(
            'toolu-safe-failed',
            'upsert_and_execute_safe_script',
            safeInput,
          ),
        ],
        'tool_use',
      ),
      message(
        'msg-safe-corrected',
        [
          toolUse(
            'toolu-safe-corrected',
            'upsert_and_execute_safe_script',
            correctedInput,
          ),
        ],
        'tool_use',
      ),
      message('msg-safe-done', [textBlock('I found the records.')]),
    ]);
    let callCount = 0;
    const mcp = mcpClientWith(async () => {
      callCount += 1;
      return callCount === 1
        ? { content: 'Correct the page limit.', isError: true }
        : { content: '{"records":[]}', isError: false };
    });
    const runtime = runtimeWith(anthropic, mcp.client);

    const completed = await drain(
      runtime.streamTurn({ message: 'Find relevant records.' }),
    );

    expect(completed.result).toMatchObject({
      status: 'completed',
      text: 'I found the records.',
    });
    expect(mcp.callTool).toHaveBeenCalledTimes(2);
    expect(
      completed.events.some(
        (event) =>
          event.type === 'approval_outcome' ||
          event.type === 'approval_required',
      ),
    ).toBe(false);
  });

  it('dispatches the exact reviewed unsafe arguments even if exposed result data is mutated', async () => {
    const reviewedInput = unsafeScriptInput();
    const expectedArguments = structuredClone(reviewedInput);
    const retainedToolUse = toolUse(
      'toolu-reviewed-arguments',
      'upsert_and_execute_unsafe_script',
      reviewedInput,
    );
    const anthropic = new QueueAnthropicClient([
      message('msg-reviewed-arguments', [retainedToolUse], 'tool_use'),
      message('msg-reviewed-done', [textBlock('The reviewed change ran.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const pending = await drain(
      runtime.streamTurn({ message: 'Update the title.' }),
    );
    const exposedApproval = pending.result.approvals[0];
    if (!exposedApproval) {
      throw new Error('Expected an approval.');
    }
    exposedApproval.name = 'open_record';
    exposedApproval.serverLabel = 'another-server';
    retainedToolUse.name = 'whoami';
    exposedApproval.arguments = JSON.stringify({
      ...expectedArguments,
      body: {
        mode: 'full',
        content: 'await client.items.destroy("item-1");',
      },
    });
    const exposedArguments = exposedApproval.parsedArguments as Record<
      string,
      unknown
    >;
    exposedArguments.site_id = 'another-site';
    exposedArguments.environment = 'production';
    exposedArguments.body = {
      mode: 'full',
      content: 'await client.items.destroy("item-1");',
    };

    const approved = await drain(
      runtime.continueApproval({
        responseId: 'msg-reviewed-arguments',
        approvalRequestId: 'toolu-reviewed-arguments',
        approve: true,
      }),
    );

    expect(approved.result.status).toBe('completed');
    expect(mcp.callTool).toHaveBeenCalledWith(
      {
        name: 'upsert_and_execute_unsafe_script',
        arguments: expectedArguments,
      },
      undefined,
    );
    const writeActivities = approved.events.flatMap((event) =>
      event.type === 'activity' &&
      event.activity.id === 'toolu-reviewed-arguments'
        ? [event.activity]
        : [],
    );
    expect(writeActivities).toHaveLength(2);
    expect(writeActivities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'in_progress',
          label: 'Updating records',
          toolName: 'upsert_and_execute_unsafe_script',
          arguments: expectedArguments,
        }),
        expect.objectContaining({
          status: 'completed',
          label: 'Updating records',
          toolName: 'upsert_and_execute_unsafe_script',
          arguments: expectedArguments,
        }),
      ]),
    );
  });

  it('reports an unknown unsafe outcome and never retries its dispatched call', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-uncertain',
        [
          toolUse(
            'toolu-uncertain',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith(async () => {
      throw new Error('connection closed after dispatch');
    });
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const failed = await drain(
      runtime.continueApproval({
        responseId: 'msg-uncertain',
        approvalRequestId: 'toolu-uncertain',
        approve: true,
      }),
    );

    expect(failed.result).toMatchObject({
      status: 'failed',
      error: {
        code: 'unsafe_outcome_unknown',
        retryable: false,
      },
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(anthropic.requests).toHaveLength(1);
    expect(mcp.close).toHaveBeenCalledOnce();

    const retry = await drain(
      runtime.continueApproval({
        responseId: 'msg-uncertain',
        approvalRequestId: 'toolu-uncertain',
        approve: true,
      }),
    );
    expect(retry.result).toMatchObject({
      status: 'failed',
      error: {
        code: 'invalid_request',
        retryable: false,
      },
    });
    expect(mcp.callTool).toHaveBeenCalledOnce();
  });

  it('retains confirmed approvals when a later Claude continuation fails', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-confirmed-before-provider-error',
        [
          toolUse(
            'toolu-confirmed-before-provider-error',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
      new TypeError('Failed to fetch'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    await drain(runtime.streamTurn({ message: 'Update the title.' }));
    const failed = await drain(
      runtime.continueApproval({
        responseId: 'msg-confirmed-before-provider-error',
        approvalRequestId: 'toolu-confirmed-before-provider-error',
        approve: true,
      }),
    );

    expect(failed.result).toMatchObject({
      status: 'failed',
      confirmedApprovalIds: ['toolu-confirmed-before-provider-error'],
      error: {
        code: 'api_error',
        retryable: true,
        message: expect.stringContaining('check the plugin settings'),
      },
    });
    expect(failed.result.error?.code).not.toBe('unsafe_outcome_unknown');
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('maps model_context_window_exceeded to a retryable incomplete turn', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-incomplete',
        [textBlock('Partial answer.')],
        'model_context_window_exceeded',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'incomplete',
      responseId: 'msg-incomplete',
      text: 'Partial answer.',
      error: {
        code: 'incomplete',
        retryable: true,
        message: CONTEXT_WINDOW_ERROR_MESSAGE,
      },
    });
    expect(anthropic.requests).toHaveLength(1);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('discards a response cut off at the output limit and retries once in smaller steps', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-truncated',
        [
          textBlock('Creating all sections now.'),
          toolUse('toolu-truncated', 'upsert_and_execute_script', {}),
        ],
        'max_tokens',
      ),
      message('msg-recovered', [textBlock('Done in smaller steps.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { events, result } = await drain(
      runtime.streamTurn({ message: 'Build the landing page.' }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-recovered',
      text: 'Creating all sections now.\n\nDone in smaller steps.',
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(events.some((event) => event.type === 'approval_required')).toBe(
      false,
    );
    expect(anthropic.requests).toHaveLength(2);
    const retryMessages = anthropic.requests[1]?.messages ?? [];
    expect(retryMessages.some((entry) => entry.role === 'assistant')).toBe(
      false,
    );
    expect(JSON.stringify(retryMessages.at(-1))).toContain(
      'reached the output limit',
    );
    // The editor learns why smaller approvals follow.
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'activity',
        activity: expect.objectContaining({
          kind: 'continuation',
          label: OUTPUT_LIMIT_RETRY_LABEL,
        }),
      }),
    );
  });

  it('stops with a retryable incomplete turn when the retry also reaches the output limit', async () => {
    const anthropic = new QueueAnthropicClient([
      message('msg-truncated-1', [textBlock('First.')], 'max_tokens'),
      message('msg-truncated-2', [textBlock('Second.')], 'max_tokens'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Build the landing page.' }),
    );

    expect(result).toMatchObject({
      status: 'incomplete',
      responseId: 'msg-truncated-2',
      text: 'First.\n\nSecond.',
      error: {
        code: 'incomplete',
        retryable: true,
        message: OUTPUT_LIMIT_ERROR_MESSAGE,
      },
    });
    expect(anthropic.requests).toHaveLength(2);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('surfaces an Anthropic refusal explanation as a non-retryable provider error', async () => {
    const refusedMessage: Message = {
      ...message('msg-refused', [], 'refusal'),
      stop_details: {
        type: 'refusal',
        category: 'general_harms',
        explanation: 'This request cannot be completed.',
      },
    };
    const anthropic = new QueueAnthropicClient([refusedMessage]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Complete this request.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      responseId: 'msg-refused',
      error: {
        code: 'api_error',
        message: 'This request cannot be completed.',
        retryable: false,
      },
    });
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('continues a pause_turn with the complete assistant blocks and no fabricated tool result', async () => {
    const pausedBlocks = [
      {
        data: 'opaque-paused-thinking',
        type: 'redacted_thinking' as const,
      },
      textBlock('Still checking. '),
    ];
    const anthropic = new QueueAnthropicClient([
      message('msg-paused', pausedBlocks, 'pause_turn'),
      message('msg-after-pause', [textBlock('Done.')]),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      responseId: 'msg-after-pause',
      text: 'Still checking. Done.',
      continuationCount: 1,
    });
    expect(anthropic.requests[1].messages.at(-1)).toEqual({
      role: 'assistant',
      content: pausedBlocks,
    });
    expect(JSON.stringify(anthropic.requests[1].messages)).not.toContain(
      'tool_result',
    );
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('normalizes browser network and CORS failures into an actionable provider message', async () => {
    const anthropic = new QueueAnthropicClient([
      new TypeError('NetworkError when attempting to fetch resource.'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: {
        code: 'api_error',
        retryable: true,
        message:
          'Anthropic couldn’t be reached from this browser: ask a project admin to check the plugin settings.',
      },
    });
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it.each([
    [
      401,
      'Invalid API key.',
      'api_error',
      false,
      'Anthropic didn’t accept the API key: ask a project admin to update it in the plugin settings.',
    ],
    [
      403,
      'The key cannot access this model.',
      'api_error',
      false,
      'Anthropic refused access to this model: ask a project admin to check the plugin settings.',
    ],
    [
      400,
      'Invalid request body.',
      'invalid_request',
      false,
      'Anthropic rejected this request with an error: Invalid request body.',
    ],
    [
      422,
      'The request could not be processed.',
      'invalid_request',
      false,
      'Anthropic rejected this request with an error: The request could not be processed.',
    ],
    [
      408,
      'Request timed out.',
      'api_error',
      true,
      'Anthropic didn’t answer in time.',
    ],
    [
      409,
      'Temporary conflict.',
      'api_error',
      true,
      'Anthropic had a temporary problem.',
    ],
    [
      429,
      'Rate limit reached.',
      'api_error',
      true,
      'Anthropic is busy right now.',
    ],
    [
      529,
      'Overloaded.',
      'api_error',
      true,
      'Anthropic had a temporary problem.',
    ],
  ] satisfies Array<[number, string, string, boolean, string]>)(
    'classifies Anthropic HTTP %i failures before offering a retry',
    async (status, message, code, retryable, expectedMessage) => {
      const anthropic = new QueueAnthropicClient([
        providerError(status, message),
      ]);
      const mcp = mcpClientWith();
      const runtime = runtimeWith(anthropic, mcp.client);

      const { result } = await drain(
        runtime.streamTurn({ message: 'Describe this project.' }),
      );

      expect(result).toMatchObject({
        status: 'failed',
        error: { code, retryable, message: expectedMessage },
      });
      expect(mcp.close).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [
      400,
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'Your credit balance is too low.',
        },
        request_id: 'req_1',
      },
      undefined,
      'Anthropic rejected this request with an error: Your credit balance is too low.',
    ],
    [
      413,
      undefined,
      '<html><body>Request too large</body></html>',
      'Anthropic rejected this request.',
    ],
  ])(
    'shows no raw HTTP %i response body from the SDK',
    async (status, body, text, message) => {
      const runtime = runtimeWith(
        new QueueAnthropicClient([
          Anthropic.APIError.generate(status, body, text, new Headers()),
        ]),
        mcpClientWith().client,
      );
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result.error).toMatchObject({ message, retryable: false });
    },
  );

  it.each([
    [
      providerError(
        undefined,
        'The API key was revoked.',
        'authentication_error',
      ),
      {
        code: 'api_error',
        retryable: false,
        message:
          'Anthropic didn’t accept the API key: ask a project admin to update it in the plugin settings.',
      },
    ],
    [
      providerError(undefined, 'Access denied.', 'permission_denied_error'),
      {
        code: 'api_error',
        retryable: false,
        message:
          'Anthropic refused access to this model: ask a project admin to check the plugin settings.',
      },
    ],
    [
      providerError(undefined, 'Invalid request.', 'invalid_request_error'),
      {
        code: 'invalid_request',
        retryable: false,
        message:
          'Anthropic rejected this request with an error: Invalid request.',
        providerDetail: 'Invalid request.',
      },
    ],
    [
      providerError(undefined, 'Overloaded.', 'overloaded_error'),
      {
        code: 'api_error',
        retryable: true,
        message: 'Anthropic is busy right now.',
      },
    ],
  ])('classifies Anthropic provider codes', async (cause, expectedError) => {
    const anthropic = new QueueAnthropicClient([cause]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result.error).toEqual(expectedError);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('keeps an interrupted Anthropic stream retryable with a concise message', async () => {
    const anthropic = new QueueAnthropicClient([
      new Error('The message stream ended unexpectedly.'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: {
        code: 'incomplete',
        retryable: true,
        message: 'Anthropic’s answer was interrupted.',
      },
    });
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('does not mislabel an ordinary TypeError as a browser or ZDR connection problem', async () => {
    const anthropic = new QueueAnthropicClient([
      new TypeError('Cannot read properties of undefined'),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Describe this project.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: {
        code: 'api_error',
        retryable: true,
        message: 'Cannot read properties of undefined',
      },
    });
    expect(result.error?.message).not.toContain('ZDR');
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('stops before discovery when the turn is already aborted', async () => {
    const anthropic = new QueueAnthropicClient([]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const controller = new AbortController();
    controller.abort();

    const { result } = await drain(
      runtime.streamTurn({
        message: 'Describe this project.',
        signal: controller.signal,
      }),
    );

    expect(result).toMatchObject({
      status: 'aborted',
      error: {
        code: 'aborted',
        retryable: false,
      },
    });
    expect(mcp.listTools).not.toHaveBeenCalled();
    expect(anthropic.requests).toHaveLength(0);
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('does not expose an approval when stopped on the final streamed text', async () => {
    const final = message(
      'msg-stop-race',
      [
        textBlock('The change is ready for review.'),
        toolUse(
          'toolu-stop-race',
          'upsert_and_execute_unsafe_script',
          unsafeScriptInput('stop-race.ts'),
        ),
      ],
      'tool_use',
    );
    const requests: MessageCreateParamsStreaming[] = [];
    const anthropic: AgentAnthropicMessagesClient = {
      stream(params) {
        requests.push(params);
        return new FakeAnthropicStream(eventsFor(final), final);
      },
    };
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);
    const controller = new AbortController();
    const events: AgentRuntimeEvent[] = [];

    const result = await runtime.runTurn(
      {
        message: 'Update the title.',
        signal: controller.signal,
      },
      (event) => {
        events.push(event);
        if (event.type === 'text_delta') {
          controller.abort();
        }
      },
    );

    expect(result).toMatchObject({
      status: 'aborted',
      approvals: [],
      error: { code: 'aborted', retryable: false },
    });
    expect(events.some((event) => event.type === 'approval_required')).toBe(
      false,
    );
    expect(requests).toHaveLength(1);
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('enforces the continuation limit across repeated safe tool calls', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-loop-1',
        [toolUse('toolu-loop-1', 'whoami', {})],
        'tool_use',
      ),
      message(
        'msg-loop-2',
        [toolUse('toolu-loop-2', 'whoami', {})],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      maxContinuations: 1,
    });

    const { result } = await drain(
      runtime.streamTurn({ message: 'Keep checking forever.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      continuationCount: 1,
      error: {
        code: 'continuation_limit',
        retryable: false,
      },
    });
    expect(anthropic.requests).toHaveLength(1);
    expect(mcp.callTool).toHaveBeenCalledOnce();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('continues 25 compact batch results representing 200,000 records and 10,000 assets without manual resumption', async () => {
    const batchCount = 25;
    const anthropic = new QueueAnthropicClient([
      ...Array.from({ length: batchCount }, (_, index) =>
        message(
          `msg-batch-${index}`,
          [
            toolUse(`batch-${index}`, 'upsert_and_execute_safe_script', {
              ...unsafeScriptInput(`batch-${index}.ts`),
              body: {
                mode: 'full',
                content: `console.log({ cursor: ${index} });`,
              },
            }),
          ],
          'tool_use',
        ),
      ),
      message('msg-scale-done', [
        textBlock('The synthetic counts are complete.'),
      ]),
    ]);
    let batch = 0;
    const mcp = mcpClientWith(async () => {
      batch += 1;
      return {
        content: JSON.stringify({
          processedRecords: batch * 8_000,
          processedAssets: batch * 400,
          nextCursor: batch < batchCount ? batch : null,
          complete: batch === batchCount,
        }),
        isError: false,
      };
    });
    const { result } = await drain(
      runtimeWith(anthropic, mcp.client).streamTurn({
        message: 'Inspect the massive synthetic project.',
      }),
    );

    expect(result).toMatchObject({
      status: 'completed',
      continuationCount: batchCount,
    });
    expect(mcp.callTool).toHaveBeenCalledTimes(batchCount);
    expect(anthropic.requests).toHaveLength(batchCount + 1);
    expect(
      lastMessageContent(
        anthropic.requests.at(-1) as MessageCreateParamsStreaming,
      ),
    ).toEqual([
      expect.objectContaining({
        content: JSON.stringify({
          processedRecords: 200_000,
          processedAssets: 10_000,
          nextCursor: null,
          complete: true,
        }),
      }),
    ]);
  });

  it('compacts older tool outputs while keeping signed assistant blocks, paired IDs and the latest cursor', async () => {
    const originals = Array.from({ length: 12 }, (_, index) => [
      thinkingBlock(`signed-thinking-${index}`),
      toolUse(`history-${index}`, 'whoami', {}),
    ]);
    const anthropic = new QueueAnthropicClient([
      ...originals.map((blocks, index) =>
        message(`msg-history-${index}`, blocks, 'tool_use'),
      ),
      message('msg-history-done', [textBlock('Done.')]),
    ]);
    let cursor = 0;
    const mcp = mcpClientWith(async () => ({
      content: `cursor=${++cursor};${'x'.repeat(35_000)}`,
      isError: false,
    }));
    const { result } = await drain(
      runtimeWith(anthropic, mcp.client).streamTurn({
        message: 'Inspect results continuously.',
      }),
    );
    expect(result.status).toBe('completed');
    const finalRequest = anthropic.requests.at(
      -1,
    ) as MessageCreateParamsStreaming;
    const assistantMessages = finalRequest.messages.filter(
      (entry) => entry.role === 'assistant',
    );
    expect(assistantMessages.map((entry) => entry.content)).toEqual(originals);
    const results = finalRequest.messages.flatMap((entry) =>
      Array.isArray(entry.content)
        ? entry.content.filter((block) => block.type === 'tool_result')
        : [],
    ) as ToolResultBlockParam[];
    expect(results.map((block) => block.tool_use_id)).toEqual(
      originals.map((_, index) => `history-${index}`),
    );
    expect(results[0]?.content).toContain(
      'INCOMPLETE: earlier tool output omitted',
    );
    expect(results.at(-1)?.content).toContain('cursor=12;');
    expect(
      results.reduce(
        (total, block) =>
          total +
          (typeof block.content === 'string' ? block.content.length : 0),
        0,
      ),
    ).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARACTERS_PER_TURN);
    expect(JSON.stringify(finalRequest).length).toBeLessThan(
      MAX_AGENT_REQUEST_CHARACTERS,
    );
    // The old request snapshot keeps the original payload, not the later marker.
    expect(lastMessageContent(anthropic.requests[1])[0]).toMatchObject({
      content: expect.stringContaining('cursor=1;'),
    });
  });

  it('fails clearly before sending oversized signed history instead of discarding protocol blocks', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-large-thinking',
        [
          thinkingBlock('x'.repeat(MAX_AGENT_REQUEST_CHARACTERS)),
          toolUse('large-thinking', 'whoami', {}),
        ],
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const { result } = await drain(
      runtimeWith(anthropic, mcp.client).streamTurn({ message: 'Inspect.' }),
    );
    expect(result.error).toMatchObject({
      code: 'incomplete',
      retryable: false,
      message: expect.stringContaining('signed reasoning'),
    });
    expect(anthropic.requests).toHaveLength(1);
    expect(mcp.callTool).toHaveBeenCalledOnce();
  });

  it.each(['auth', 'cancel'] as const)(
    'keeps read-only and %s termination after compacting a continuous turn',
    async (failure) => {
      const controller = new AbortController();
      const anthropic = new QueueAnthropicClient(
        Array.from({ length: 13 }, (_, index) =>
          message(
            `bounded-read-${index}`,
            [toolUse(`bounded-tool-${index}`, 'whoami', {})],
            'tool_use',
          ),
        ),
      );
      let calls = 0;
      const mcp = mcpClientWith(async () => {
        calls += 1;
        if (calls === 12) {
          if (failure === 'auth')
            return {
              content: 'Reconnect required.',
              isError: true,
              authenticationRequired: true,
            };
          controller.abort();
          throw new DOMException('Cancelled.', 'AbortError');
        }
        return {
          content: `cursor=${calls};${'x'.repeat(35_000)}`,
          isError: false,
        };
      });
      const { result } = await drain(
        runtimeWith(anthropic, mcp.client, { readOnly: true }).streamTurn({
          message: 'Read bounded output.',
          signal: controller.signal,
        }),
      );
      expect(result).toMatchObject({
        status: failure === 'auth' ? 'failed' : 'aborted',
        error: {
          code: failure === 'auth' ? 'mcp_auth_required' : 'aborted',
          retryable: false,
        },
      });
      expect(anthropic.requests).toHaveLength(12);
      expect(mcp.callTool).toHaveBeenCalledTimes(12);
      expect(mcp.close).toHaveBeenCalledOnce();
      const final = anthropic.requests[11];
      expect(JSON.stringify(final.tools)).not.toContain(
        'upsert_and_execute_unsafe_script',
      );
      expect(JSON.stringify(final.messages)).toContain(
        'INCOMPLETE: earlier tool output omitted',
      );
      expect(JSON.stringify(final.messages)).toContain('cursor=11;');
    },
  );

  it('bounds aggregate tool-result content across a turn', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-result-budget',
        [
          toolUse('toolu-result-budget-a', 'whoami', {}),
          toolUse('toolu-result-budget-b', 'whoami', {}),
        ],
        'tool_use',
      ),
      message('msg-result-budget-done', [textBlock('Results summarized.')]),
    ]);
    const mcp = mcpClientWith(async () => ({
      content: 'x'.repeat(MAX_TOOL_RESULT_CHARACTERS_PER_TURN + 100),
      isError: false,
    }));
    const runtime = runtimeWith(anthropic, mcp.client);

    const { result } = await drain(
      runtime.streamTurn({ message: 'Read both results.' }),
    );

    expect(result.status).toBe('completed');
    const results = lastMessageContent(anthropic.requests[1]) as Array<{
      content: string;
    }>;
    expect(results[0]?.content).toContain('[tool result truncated]');
    expect(results[0]?.content.length).toBeLessThanOrEqual(
      MAX_TOOL_RESULT_CHARACTERS_PER_TURN,
    );
    expect(results[1]?.content).toContain('INCOMPLETE');
    expect(
      results.every(
        (block) => block.content.length <= MAX_TOOL_RESULT_CHARACTERS,
      ),
    ).toBe(true);
    expect(
      results.reduce((total, block) => total + block.content.length, 0),
    ).toBeLessThan(MAX_TOOL_RESULT_CHARACTERS_PER_TURN + 100);
  });

  it('enforces the aggregate MCP tool-call limit independently of continuations', async () => {
    const anthropic = new QueueAnthropicClient([
      message(
        'msg-tool-limit',
        Array.from({ length: MAX_AGENT_TOOL_CALLS_PER_TURN + 1 }, (_, index) =>
          toolUse(`toolu-limit-${index}`, 'whoami', {}),
        ),
        'tool_use',
      ),
    ]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client, {
      maxContinuations: 20,
    });

    const { result } = await drain(
      runtime.streamTurn({ message: 'Keep checking forever.' }),
    );

    expect(result).toMatchObject({
      status: 'failed',
      error: {
        code: 'continuation_limit',
        retryable: false,
      },
    });
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it('closes the browser MCP session once when disposed repeatedly', async () => {
    const anthropic = new QueueAnthropicClient([]);
    const mcp = mcpClientWith();
    const runtime = runtimeWith(anthropic, mcp.client);

    expect(runtime.dispose).toBeTypeOf('function');
    await runtime.dispose?.();
    await runtime.dispose?.();

    expect(mcp.close).toHaveBeenCalledOnce();
  });
});

describe('Anthropic MCP authentication and access', () => {
  it.each([
    'content_view_only',
    'unknown',
    'content_only',
    'unrestricted',
  ] as const)('applies OAuth %s to tools and local uploads', async (level) => {
    for (const readOnly of [false, true]) {
      const client = new QueueAnthropicClient([
        message('access', [textBlock('Ready')]),
      ]);
      const sdk = mcpClientWith();
      // biome-ignore lint/performance/noAwaitInLoops: Each permission case has its own runtime and isolated assertions.
      await runtimeWith(client, sdk.client, {
        readOnly,
        mcpAccessLevel: level,
        createDatoAsset: vi.fn(),
      }).runTurn({ message: 'Read' });
      const request = client.requests[0];
      const writable =
        !readOnly && (level === 'content_only' || level === 'unrestricted');
      expect(
        JSON.stringify(request.tools).includes(
          'upsert_and_execute_unsafe_script',
        ),
      ).toBe(writable);
      expect(JSON.stringify(request.tools).includes('create_dato_asset')).toBe(
        writable,
      );
      expect(JSON.stringify(request.tools)).toContain(
        'upsert_and_execute_safe_script',
      );
      expect(JSON.stringify(request.system)).toContain(level);
    }
  });

  it.each(['http', 'metadata'])(
    'stops safe tool dispatch after %s authentication failure',
    async (kind) => {
      const client = new QueueAnthropicClient([
        message(
          'read',
          [toolUse('read-1', 'whoami', {}), toolUse('read-2', 'whoami', {})],
          'tool_use',
        ),
      ]);
      const sdk = mcpClientWith(async () => {
        if (kind === 'http') throw new DatoMcpAuthenticationError();
        return {
          content: 'Please authenticate',
          isError: true,
          authenticationRequired: true,
        };
      });
      const result = await runtimeWith(client, sdk.client).runTurn({
        message: 'Read',
      });
      expect(result.error).toMatchObject({
        code: 'mcp_auth_required',
        retryable: false,
      });
      expect(sdk.callTool).toHaveBeenCalledTimes(1);
      expect(client.requests).toHaveLength(1);
    },
  );

  it('rechecks cancellation after awaited write access and before the journal guard', async () => {
    const args = unsafeScriptInput();
    const client = new QueueAnthropicClient([
      message(
        'write',
        [toolUse('write-1', 'upsert_and_execute_unsafe_script', args)],
        'tool_use',
      ),
    ]);
    const sdk = mcpClientWith();
    const runtime = runtimeWith(client, sdk.client);
    const proposal = await runtime.runTurn({ message: 'Update' });
    const controller = new AbortController();
    const beforeDispatch = vi.fn();
    const result = await runtime.submitApprovals({
      responseId: proposal.responseId ?? '',
      decisions: [{ approvalRequestId: 'write-1', approve: true }],
      signal: controller.signal,
      unsafeDispatchCallbacks: {
        prepareDispatch: async () => {
          controller.abort();
        },
        beforeDispatch,
      },
    });
    expect(sdk.callTool).not.toHaveBeenCalled();
    expect(beforeDispatch).not.toHaveBeenCalled();
    expect(result.error?.code).toBe('aborted');
  });

  it('retains an uncertain unsafe result on authentication loss and does not repeat it', async () => {
    const client = new QueueAnthropicClient([
      message(
        'write',
        [
          toolUse(
            'write-1',
            'upsert_and_execute_unsafe_script',
            unsafeScriptInput(),
          ),
        ],
        'tool_use',
      ),
    ]);
    const sdk = mcpClientWith(async () => ({
      content: 'Authenticate again',
      isError: true,
      authenticationRequired: true,
    }));
    const runtime = runtimeWith(client, sdk.client);
    const proposal = await runtime.runTurn({ message: 'Update' });
    const args = {
      responseId: proposal.responseId ?? '',
      decisions: [{ approvalRequestId: 'write-1', approve: true }],
      unsafeDispatchCallbacks: { beforeDispatch: vi.fn() },
    };
    const result = await runtime.submitApprovals(args);
    expect(result.error).toMatchObject({
      code: 'unsafe_outcome_unknown',
      mcpAuthRequired: true,
      retryable: false,
    });
    await runtime.submitApprovals(args);
    expect(sdk.callTool).toHaveBeenCalledOnce();
  });
});

describe('custom Anthropic-compatible endpoint', () => {
  const endpoint = {
    baseUrl: 'https://llm.example.com/anthropic',
    authHeader: 'bearer' as const,
    useCorsProxy: false,
    capabilities: {
      maxOutputTokens: 16_000,
      reasoning: false,
      promptCaching: false,
    },
  };

  it('refuses to start without a tested endpoint', () => {
    expect(() =>
      createAgentRuntime({
        provider: 'anthropic-compatible',
        apiKey: 'gateway-key',
        mcpAccessToken: 'mcp-token',
      } as Parameters<typeof createAgentRuntime>[0]),
    ).toThrow('has not passed its test');
  });

  it.each([
    [
      JSON.stringify({
        type: 'error',
        error: { type: 'billing_error', message: 'Add credits.' },
        metadata: { reason: 'budget' },
      }),
      'The custom endpoint rejected this request with an error: Add credits.',
    ],
    [
      '<html><body>Payment required</body></html>',
      'The custom endpoint rejected this request.',
    ],
  ])('shows no raw response body in a failed chat', async (body, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 402 })),
    );
    try {
      const runtime = runtimeWith(undefined, mcpClientWith().client, {
        provider: 'anthropic-compatible',
        apiKey: 'gateway-key',
        endpoint,
        model: 'vendor/model',
        modelMaxOutputTokens: 16_000,
      });
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result.error).toMatchObject({ message, retryable: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('calls a gateway as a tested endpoint, and names it in errors', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ error: { message: 'Unknown model' } }, { status: 400 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const runtime = runtimeWith(undefined, mcpClientWith().client, {
        provider: 'openrouter',
        apiKey: 'gateway-key',
        endpoint: {
          ...endpoint,
          baseUrl: 'https://openrouter.ai/api',
          authHeader: 'bearer',
          useCorsProxy: false,
        },
        model: 'vendor/model',
        modelMaxOutputTokens: 16_000,
      });
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result.error?.message).toBe(
        'OpenRouter rejected this request with an error: Unknown model',
      );
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        'https://openrouter.ai/api/v1/messages',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hides the key when the endpoint repeats it, whatever its shape', async () => {
    const apiKey = 'sk-abcdefghijklmnop.gateway/part';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { error: { message: `No budget for ${apiKey}` } },
          { status: 402 },
        ),
      ),
    );
    try {
      const runtime = runtimeWith(undefined, mcpClientWith().client, {
        provider: 'anthropic-compatible',
        apiKey,
        endpoint,
        model: 'vendor/model',
        modelMaxOutputTokens: 16_000,
      });
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result.error?.providerDetail).toBe('No budget for [redacted]');
      expect(JSON.stringify(result)).not.toContain('gateway/part');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    [
      { authHeader: 'x-api-key' as const, useCorsProxy: false },
      'https://llm.example.com/anthropic/v1/messages',
      ['anthropic-version', 'content-type', 'x-api-key'],
    ],
    [
      { authHeader: 'x-api-key' as const, useCorsProxy: true },
      'https://cors-proxy.datocms.com/?url=https%3A%2F%2Fllm.example.com%2Fanthropic%2Fv1%2Fmessages',
      ['authorization', 'content-type'],
    ],
  ])('chats with %o', async (connection, expectedUrl, expectedHeaders) => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
      mockGatewayResponse(
        new Headers(init.headers),
        JSON.parse(String(init.body)),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const runtime = runtimeWith(undefined, mcpClientWith().client, {
        provider: 'anthropic-compatible',
        apiKey: 'gateway-key',
        endpoint: { ...endpoint, ...connection },
        model: 'vendor/model',
        modelMaxOutputTokens: 16_000,
      });
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result).toMatchObject({ status: 'completed', text: 'OK' });
    } finally {
      vi.unstubAllGlobals();
    }
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(expectedUrl);
    expect([...new Headers(init?.headers).keys()].sort()).toEqual(
      expectedHeaders,
    );
  });

  it('calls only the endpoint, without the DatoCMS token or rejected fields', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
      mockGatewayResponse(
        new Headers(init.headers),
        JSON.parse(String(init.body)),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const runtime = runtimeWith(undefined, mcpClientWith().client, {
        provider: 'anthropic-compatible',
        apiKey: 'gateway-key',
        endpoint,
        model: 'vendor/model',
        modelMaxOutputTokens: 16_000,
      });
      const result = await runtime.runTurn({ message: 'Hello' });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ status: 'completed', text: 'OK' });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    const body = JSON.parse(String(init?.body));
    expect(url).toBe('https://llm.example.com/anthropic/v1/messages');
    expect(body).toMatchObject({ model: 'vendor/model', max_tokens: 16_000 });
    expect(typeof body.system).toBe('string');
    for (const field of ['thinking', 'output_config', 'cache_control']) {
      expect(body).not.toHaveProperty(field);
    }
    expect(JSON.stringify(init)).not.toContain('mcp-token');
  });
});
