import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listOpenAiProviderModels,
  type ProviderModel,
  providerModelOptionLabel,
} from '../lib/providerModels';
import { fakeCtx } from '../test/canvas';
import { mockGatewayResponse } from '../test/mockGateway';
import ConfigScreen from './ConfigScreen';

const modelMocks = vi.hoisted(() => ({
  listProviderModels: vi.fn(),
}));

const cmaMocks = vi.hoisted(() => ({
  buildClient: vi.fn(),
  listRoles: vi.fn(),
}));

vi.mock('@datocms/cma-client-browser', () => ({
  buildClient: cmaMocks.buildClient,
}));

vi.mock('../lib/providerModels', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../lib/providerModels')>();
  return {
    ...original,
    listProviderModels: modelMocks.listProviderModels,
  };
});

const OPENAI_MODEL = {
  id: 'gpt-5.6-terra',
  label: 'gpt-5.6-terra',
  reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
};

const CLAUDE_OPUS = {
  id: 'claude-opus-4-8',
  label: 'Claude Opus 4.8',
  maxOutputTokens: 128_000,
  reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
} satisfies ProviderModel;

const CLAUDE_SONNET = {
  id: 'claude-sonnet-5',
  label: 'Claude Sonnet 5',
  maxOutputTokens: 64_000,
  reasoningEfforts: ['low', 'high', 'max'],
} satisfies ProviderModel;

const PARAMETERS = {
  provider: 'openai',
  openAiApiKey: 'sk-project',
  model: 'gpt-5.6-terra',
  reasoningEffort: 'medium',
  openAiFastMode: false,
  anthropicApiKey: '',
  anthropicModel: '',
  anthropicModelMaxOutputTokens: null,
  anthropicReasoningEffort: 'high',
  anthropicFastMode: false,
  additionalInstructions: '',
  readOnly: false,
  enableRecordSidebar: true,
  allowedRoleIds: ['editor-role', 'reviewer-role'],
};

const ROLES_LABEL = 'Roles that can use Dato Agent';

function createCtx({
  canEditSchema = true,
  canManageUsers = true,
  parameters = PARAMETERS,
}: {
  canEditSchema?: boolean;
  canManageUsers?: boolean;
  parameters?: Record<string, unknown>;
} = {}) {
  const updatePluginParameters = vi.fn().mockResolvedValue(undefined);
  const ctx = fakeCtx<RenderConfigScreenCtx>({
    mode: 'renderConfigScreen',
    plugin: { attributes: { parameters } },
    currentRole: {
      id: 'editor-role',
      attributes: { can_edit_schema: !canEditSchema },
      meta: {
        final_permissions: {
          can_edit_schema: canEditSchema,
          can_manage_users: canManageUsers,
        },
      },
    },
    currentUserAccessToken: 'current-user-token',
    environment: 'primary',
    cmaBaseUrl: 'https://site-api.example.com',
    updatePluginParameters,
  });

  return {
    alert: vi.mocked(ctx.alert),
    ctx,
    notice: vi.mocked(ctx.notice),
    updatePluginParameters,
  };
}

async function finishModelDiscovery() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
}

async function finishRoleDiscovery() {
  await act(async () => {
    await Promise.resolve();
  });
}

// The search input of a select. A disabled select hides it from the
// accessibility tree, thus the query goes through its label.
function combobox(name: string) {
  return screen.getByLabelText(name);
}

type GroupName = 'Model provider' | 'Agent behavior' | 'Access';

/** The form of a topic of the settings: it is named after the topic */
function settingsForm(group: GroupName) {
  return screen.getByRole('form', { name: group });
}

/** Each topic saves its own values, with the Save after its fields */
function saveButton(group: GroupName) {
  return within(settingsForm(group)).getByRole('button', { name: 'Save' });
}

async function clickSave(group: GroupName) {
  fireEvent.click(saveButton(group));
  await act(async () => {});
}

// The text that a single select shows for its value: the select draws it
// next to its search input
function shownValue(select: HTMLElement) {
  return select.parentElement?.parentElement?.textContent ?? '';
}

async function openMenu(select: HTMLElement) {
  fireEvent.keyDown(select, { key: 'ArrowDown' });
  await act(async () => {});
}

async function closeMenu(select: HTMLElement) {
  fireEvent.keyDown(select, { key: 'Escape' });
  await act(async () => {});
}

async function menuOptions(select: HTMLElement) {
  await openMenu(select);
  const options = screen
    .getAllByRole('option')
    .map((option) => option.textContent);
  await closeMenu(select);
  return options;
}

async function pickOption(select: HTMLElement, name: string) {
  await openMenu(select);
  fireEvent.click(screen.getByRole('option', { name }));
  await act(async () => {});
}

// "Refresh models" is an action in the footer of the menu of the model
async function refreshModels(select: HTMLElement) {
  await openMenu(select);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }));
  await act(async () => {});
}

// Two to five reasoning levels are radios, to compare at a glance: each
// option shows its name, then what it does. Six levels are a select.
function effortRadios() {
  return within(screen.getByRole('radiogroup', { name: 'Reasoning effort' }))
    .getAllByRole('radio')
    .map((radio) => radio.closest('label')?.textContent);
}

function checkedEffort() {
  return within(
    screen.getByRole('radiogroup', { name: 'Reasoning effort' }),
  ).getByRole('radio', { checked: true });
}

// The chosen roles show as pills, each with its name and a "Remove" button
function chosenRoles() {
  return screen
    .queryAllByRole('button', { name: 'Remove' })
    .map((button) => button.parentElement?.textContent);
}

function removeButtonOf(role: string) {
  const button = screen
    .getAllByRole('button', { name: 'Remove' })
    .find((candidate) => candidate.parentElement?.textContent === role);
  if (!button) {
    throw new Error(`The role ${role} is not chosen`);
  }
  return button;
}

describe('ConfigScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    modelMocks.listProviderModels.mockReset();
    modelMocks.listProviderModels.mockResolvedValue([OPENAI_MODEL]);
    cmaMocks.buildClient.mockReset();
    cmaMocks.listRoles.mockReset();
    cmaMocks.listRoles.mockResolvedValue([
      { id: 'editor-role', name: 'Editor' },
      { id: 'reviewer-role', name: 'Reviewer' },
    ]);
    cmaMocks.buildClient.mockReturnValue({
      roles: { list: cmaMocks.listRoles },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('uses kit fields for the provider and keeps the OpenAI default', async () => {
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(shownValue(combobox('Provider'))).toBe('OpenAI');
    expect(screen.getByLabelText('API key*')).toBeRequired();
    expect(screen.getByLabelText('API key*')).toBeEnabled();
    expect(screen.getByLabelText('API key*')).toHaveAttribute(
      'type',
      'password',
    );
    expect(combobox('Model*')).toBeRequired();
    // Loaded models need no word under the select
    expect(combobox('Model*')).not.toHaveAccessibleDescription();
    expect(screen.getByRole('checkbox', { name: 'Fast mode' })).toBeEnabled();
    expect(
      screen.getByText('Faster answers at a higher cost from the provider.'),
    ).toBeVisible();
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(modelMocks.listProviderModels).toHaveBeenCalledWith(
      'openai',
      'sk-project',
      expect.any(AbortSignal),
    );
  });

  it('switches provider fields without losing inactive OpenAI values', async () => {
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    await pickOption(combobox('Provider'), 'Anthropic');
    expect(screen.getByLabelText('API key*')).toHaveValue('');
    expect(combobox('Model*')).toBeDisabled();

    modelMocks.listProviderModels.mockResolvedValueOnce([
      CLAUDE_OPUS,
      CLAUDE_SONNET,
    ]);
    fireEvent.change(screen.getByLabelText('API key*'), {
      target: { value: 'sk-ant-project' },
    });
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await finishModelDiscovery();

    expect(modelMocks.listProviderModels).toHaveBeenLastCalledWith(
      'anthropic',
      'sk-ant-project',
      expect.any(AbortSignal),
    );
    expect(shownValue(combobox('Model*'))).toBe(
      providerModelOptionLabel(CLAUDE_SONNET),
    );
    expect(saveButton('Model provider')).not.toHaveAttribute('aria-disabled');

    await pickOption(combobox('Provider'), 'OpenAI');
    expect(screen.getByLabelText('API key*')).toHaveValue('sk-project');
    expect(shownValue(combobox('Model*'))).toBe(OPENAI_MODEL.label);
  });

  it('offers only effort levels reported by the selected Claude model', async () => {
    modelMocks.listProviderModels.mockResolvedValue([
      CLAUDE_OPUS,
      CLAUDE_SONNET,
    ]);
    const { ctx } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic',
        openAiApiKey: '',
        anthropicApiKey: 'sk-ant-project',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(shownValue(combobox('Model*'))).toBe(
      providerModelOptionLabel(CLAUDE_SONNET),
    );
    // Three levels: radios, each with what it trades under its name
    expect(checkedEffort()).toHaveAccessibleName(/^High \(Recommended\)/);
    expect(effortRadios()).toEqual([
      'LowFaster answers',
      'High (Recommended)More careful, slower',
      'MaxSlowest, highest cost',
    ]);
  });

  it('shows a single supported level as text, with nothing to pick', async () => {
    modelMocks.listProviderModels.mockResolvedValue([
      { id: 'gpt-5-pro', label: 'gpt-5-pro', reasoningEfforts: ['high'] },
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, model: 'gpt-5-pro' },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    const effort = screen.getByLabelText('Reasoning effort');
    expect(effort.tagName).toBe('OUTPUT');
    expect(effort).toHaveTextContent('High — more careful, slower');
    expect(effort).toHaveAccessibleDescription(
      'The selected model supports only this level.',
    );
    expect(
      screen.queryByRole('radiogroup', { name: 'Reasoning effort' }),
    ).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Reasoning effort' })).toBe(
      null,
    );

    // The model's only level replaces the saved one
    await clickSave('Model provider');
    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-5-pro', reasoningEffort: 'high' }),
    );
  });

  it('names each provider option', async () => {
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(await menuOptions(combobox('Provider'))).toEqual([
      'OpenAI',
      'Anthropic',
      'Vercel AI Gateway',
      'OpenRouter',
      'Anthropic-compatible endpoint',
    ]);
  });

  it('saves a custom endpoint only after its test passes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) =>
        mockGatewayResponse(
          new Headers(init.headers),
          JSON.parse(String(init.body)),
        ),
      ),
    );
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();
    await pickOption(combobox('Provider'), 'Anthropic-compatible endpoint');

    expect(screen.getByLabelText('API key*')).toHaveValue('');
    expect(
      screen.getByRole('checkbox', { name: 'Use the DatoCMS CORS proxy' }),
    ).not.toBeChecked();
    for (const [label, value] of [
      ['Endpoint URL*', 'https://llm.example.com/anthropic'],
      ['API key*', 'gateway-key'],
      ['Model ID*', 'vendor/model'],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await screen.findByText('Connection test passed');
    expect(saveButton('Model provider')).not.toHaveAttribute('aria-disabled');

    fireEvent.change(screen.getByLabelText('Model ID*'), {
      target: { value: 'vendor/other' },
    });
    expect(screen.queryByText('Connection test passed')).toBeNull();
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await screen.findByText('Connection test passed');
    fireEvent.click(saveButton('Model provider'));
    await vi.waitFor(() =>
      expect(updatePluginParameters).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'anthropic-compatible',
          openAiApiKey: 'sk-project',
          customEndpointModel: 'vendor/other',
          customEndpointUseCorsProxy: false,
          customEndpointCapabilities: {
            maxOutputTokens: 64_000,
            reasoning: true,
            promptCaching: true,
          },
        }),
      ),
    );
    vi.unstubAllGlobals();
  });

  it('sets up a gateway: loads its models, tests, and saves its own key', async () => {
    const requests: Array<{ url: string; key: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        requests.push({ url, key: headers.get('authorization') });
        return mockGatewayResponse(headers, JSON.parse(String(init?.body)));
      }),
    );
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();
    await pickOption(combobox('Provider'), 'OpenRouter');
    vi.useRealTimers();

    modelMocks.listProviderModels.mockResolvedValue([
      {
        id: 'anthropic/claude-sonnet-5.6',
        label: 'Claude Sonnet 5.6',
        reasoningEfforts: [],
        recommended: true,
      },
      { id: 'vendor/other', label: 'Other', reasoningEfforts: [] },
    ]);
    // The key of the other provider isn't carried over
    expect(screen.getByLabelText('API key*')).toHaveValue('');
    expect(
      screen.getByText('Add an API key to load the models.'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('API key*'), {
      target: { value: 'gateway-key' },
    });
    // The recommended model is the default
    await screen.findByText('Claude Sonnet 5.6', {}, { timeout: 3000 });
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await screen.findByText('Connection test passed');
    fireEvent.click(saveButton('Model provider'));
    await vi.waitFor(() =>
      expect(updatePluginParameters).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'openrouter',
          openAiApiKey: 'sk-project',
          gateways: {
            vercel: { apiKey: '', model: '', capabilities: null },
            openrouter: {
              apiKey: 'gateway-key',
              model: 'anthropic/claude-sonnet-5.6',
              capabilities: {
                maxOutputTokens: 64_000,
                reasoning: true,
                promptCaching: true,
              },
            },
          },
        }),
      ),
    );
    expect(
      requests.every(
        ({ url, key }) =>
          url.startsWith('https://openrouter.ai/api/v1/') &&
          key === 'Bearer gateway-key',
      ),
    ).toBe(true);
    vi.unstubAllGlobals();
  });

  it('doesn’t test a gateway model that the list of a new key lacks', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
      mockGatewayResponse(
        new Headers(init.headers),
        JSON.parse(String(init.body)),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    modelMocks.listProviderModels.mockResolvedValue([
      { id: 'vendor/other', label: 'Other', reasoningEfforts: [] },
    ]);
    const { ctx } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'openrouter',
        gateways: {
          openrouter: {
            apiKey: 'old-key',
            model: 'vendor/model',
            capabilities: {
              maxOutputTokens: 64_000,
              reasoning: true,
              promptCaching: true,
            },
          },
        },
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    fireEvent.change(screen.getByLabelText('API key*'), {
      target: { value: 'gateway-key' },
    });
    await finishModelDiscovery();
    // The select shows no model: the old one would be tested unseen
    expect(shownValue(combobox('Model*'))).not.toContain('vendor/model');

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await finishModelDiscovery();
    expect(
      screen.getByText('Choose a model returned by OpenRouter.'),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it.each([
    'https://llm.example.com/anthropic/v1/messages',
    'https://llm.example.com/anthropic/',
  ])('shows where the requests go for %s', async (url) => {
    const { ctx } = createCtx({
      parameters: { ...PARAMETERS, provider: 'anthropic-compatible' },
    });
    render(<ConfigScreen ctx={ctx} />);
    expect(
      screen.getByText(/^Paste the full URL of the Messages endpoint/),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Endpoint URL*'), {
      target: { value: url },
    });
    expect(
      screen.getByText(
        /^Requests go to https:\/\/llm\.example\.com\/anthropic\/v1\/messages\./,
      ),
    ).toBeInTheDocument();
  });

  it('can test again after an edit and its undo during a test', async () => {
    let isStalled = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        if (isStalled) {
          return new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        }
        return mockGatewayResponse(
          new Headers(init.headers),
          JSON.parse(String(init.body)),
        );
      }),
    );
    const { ctx } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic-compatible',
        customEndpointUrl: 'https://llm.example.com/anthropic',
        customEndpointApiKey: 'gateway-key',
        customEndpointModel: 'vendor/model',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    vi.useRealTimers();
    const testButton = () =>
      screen.getByRole('button', { name: /Test connection/ });

    fireEvent.click(testButton());
    expect(testButton()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Testing the connection…')).toHaveAttribute(
      'role',
      'status',
    );
    for (const value of ['vendor/other', 'vendor/model']) {
      fireEvent.change(screen.getByLabelText('Model ID*'), {
        target: { value },
      });
    }
    expect(testButton()).not.toHaveAttribute('aria-busy');

    isStalled = false;
    fireEvent.click(testButton());
    await screen.findByText('Connection test passed');
    vi.unstubAllGlobals();
  });

  it('refuses the CORS proxy for a URL on this computer', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { ctx } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic-compatible',
        customEndpointUrl: 'http://localhost:4000',
        customEndpointApiKey: 'gateway-key',
        customEndpointModel: 'vendor/model',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    const message =
      'The proxy can’t reach a URL on your computer. Turn it off.';
    expect(screen.queryByText(message)).toBeNull();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Use the DatoCMS CORS proxy' }),
    );
    expect(screen.getByText(message)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('marks Medium as the recommended OpenAI balance', async () => {
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(await menuOptions(combobox('Reasoning effort'))).toContain(
      'Medium — balanced (Recommended)',
    );
  });

  it('saves fast mode independently for OpenAI', async () => {
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Fast mode' }));
    await clickSave('Model provider');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        openAiFastMode: true,
        anthropicFastMode: false,
      }),
    );
  });

  it('finishes saving without waiting for the success notice to dismiss', async () => {
    const { ctx, notice, updatePluginParameters } = createCtx();
    notice.mockReturnValue(new Promise(() => {}));
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: 'Use sentence case.' } },
    );
    await clickSave('Agent behavior');

    expect(updatePluginParameters).toHaveBeenCalledOnce();
    expect(notice).toHaveBeenCalledWith('Settings saved.');
    expect(saveButton('Agent behavior')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(saveButton('Agent behavior')).not.toHaveAttribute('aria-busy');
  });

  it('alerts when the settings cannot be saved', async () => {
    const { alert, ctx, notice, updatePluginParameters } = createCtx();
    updatePluginParameters.mockRejectedValueOnce(new Error('Network down'));
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Access');

    expect(alert).toHaveBeenCalledWith(
      'The settings couldn’t be saved: Network down',
    );
    expect(notice).not.toHaveBeenCalled();
    expect(saveButton('Access')).toBeEnabled();
    expect(saveButton('Access')).not.toHaveAttribute('aria-disabled');
  });

  it('enables Anthropic fast mode only for supported Opus models', async () => {
    modelMocks.listProviderModels.mockResolvedValue([
      CLAUDE_OPUS,
      CLAUDE_SONNET,
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic',
        openAiApiKey: '',
        anthropicApiKey: 'sk-ant-project',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(screen.getByRole('checkbox', { name: 'Fast mode' })).toBeDisabled();
    expect(
      screen.getByText('Not available for the selected Claude model.'),
    ).toBeVisible();

    await pickOption(combobox('Model*'), providerModelOptionLabel(CLAUDE_OPUS));
    expect(screen.getByRole('checkbox', { name: 'Fast mode' })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fast mode' }));
    await clickSave('Model provider');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        anthropicFastMode: true,
        anthropicModel: CLAUDE_OPUS.id,
      }),
    );
  });

  it('selects and saves a newer OpenAI model returned by the model API', async () => {
    const fetchModels = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { id: OPENAI_MODEL.id },
            { id: 'gpt-6-astra' },
            { id: 'gpt-6.1-sol' },
            { id: 'gpt-image-2' },
          ],
        }),
      ),
    );
    modelMocks.listProviderModels.mockImplementationOnce(
      (_provider: string, apiKey: string, signal: AbortSignal) =>
        listOpenAiProviderModels(apiKey, signal, fetchModels),
    );
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, reasoningEffort: 'none' },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    const model = combobox('Model*');
    const models = await menuOptions(model);
    expect(models).toContain('gpt-6.1-sol');
    expect(models).not.toContain('gpt-image-2');

    // Six levels, with None: a select
    expect(screen.getByRole('combobox', { name: 'Reasoning effort' })).toBe(
      combobox('Reasoning effort'),
    );

    await pickOption(model, 'gpt-6-astra');
    // The model has five levels, without None: High takes the place of None.
    // Five levels to compare are radios.
    expect(
      screen.queryByRole('combobox', { name: 'Reasoning effort' }),
    ).toBeNull();
    expect(effortRadios()).toEqual([
      'LowFaster answers',
      'Medium (Recommended)Balanced',
      'HighMore careful, slower',
      'X-highSlower, higher cost',
      'MaxSlowest, highest cost',
    ]);
    expect(checkedEffort()).toHaveAccessibleName(/^High/);

    await clickSave('Model provider');
    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6-astra',
        reasoningEffort: 'high',
      }),
    );
  });

  it('refreshes available models without changing credentials or the selected model', async () => {
    modelMocks.listProviderModels.mockResolvedValueOnce([OPENAI_MODEL]);
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    modelMocks.listProviderModels.mockResolvedValueOnce([
      OPENAI_MODEL,
      { ...OPENAI_MODEL, id: 'gpt-6.1-sol', label: 'gpt-6.1-sol' },
    ]);
    // A secondary action of the select: in the footer of its menu, not in
    // a row of buttons under the field
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull();
    await refreshModels(combobox('Model*'));
    expect(screen.getByText('Waiting to load models…')).toBeVisible();
    expect(combobox('Model*')).toBeDisabled();
    await finishModelDiscovery();

    expect(modelMocks.listProviderModels).toHaveBeenCalledTimes(2);
    expect(modelMocks.listProviderModels).toHaveBeenLastCalledWith(
      'openai',
      'sk-project',
      expect.any(AbortSignal),
    );
    const model = combobox('Model*');
    expect(shownValue(model)).toBe(OPENAI_MODEL.label);
    expect(await menuOptions(model)).toContain('gpt-6.1-sol');
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('lets an empty model list be refreshed when a model becomes available', async () => {
    modelMocks.listProviderModels
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([OPENAI_MODEL]);
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(
      screen.getByText('No compatible models for this API key.'),
    ).toBeVisible();
    await refreshModels(combobox('Model*'));
    await finishModelDiscovery();
    expect(shownValue(combobox('Model*'))).toBe(OPENAI_MODEL.label);
    expect(
      screen.queryByText('No compatible models for this API key.'),
    ).not.toBeInTheDocument();
  });

  it('saves the active Anthropic model selected from discovery', async () => {
    modelMocks.listProviderModels.mockResolvedValue([
      CLAUDE_OPUS,
      CLAUDE_SONNET,
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic',
        openAiApiKey: '',
        anthropicApiKey: 'sk-ant-project',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    await clickSave('Model provider');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'anthropic',
        openAiApiKey: '',
        model: 'gpt-5.6-terra',
        anthropicApiKey: 'sk-ant-project',
        anthropicModel: 'claude-sonnet-5',
        anthropicModelMaxOutputTokens: 64_000,
        anthropicReasoningEffort: 'high',
      }),
    );
  });

  it('normalizes model capabilities before an immediate model-switch save', async () => {
    modelMocks.listProviderModels.mockResolvedValue([
      CLAUDE_OPUS,
      CLAUDE_SONNET,
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic',
        openAiApiKey: '',
        anthropicApiKey: 'sk-ant-project',
        anthropicModel: CLAUDE_OPUS.id,
        anthropicModelMaxOutputTokens: CLAUDE_OPUS.maxOutputTokens,
        anthropicReasoningEffort: 'xhigh',
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    await pickOption(
      combobox('Model*'),
      providerModelOptionLabel(CLAUDE_SONNET),
    );
    // From five levels to three: still radios
    expect(checkedEffort()).toHaveAccessibleName(/^High \(Recommended\)/);
    expect(effortRadios()).toHaveLength(3);
    await clickSave('Model provider');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'anthropic',
        anthropicModel: CLAUDE_SONNET.id,
        anthropicModelMaxOutputTokens: CLAUDE_SONNET.maxOutputTokens,
        anthropicReasoningEffort: 'high',
      }),
    );
  });

  it('does not count the output limit filled in on load as a change', async () => {
    modelMocks.listProviderModels.mockResolvedValue([CLAUDE_SONNET]);
    const { ctx } = createCtx({
      parameters: {
        ...PARAMETERS,
        provider: 'anthropic',
        anthropicApiKey: 'sk-ant-project',
        anthropicModel: CLAUDE_SONNET.id,
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    expect(shownValue(combobox('Model*'))).toBe(
      providerModelOptionLabel(CLAUDE_SONNET),
    );
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('offers a retry against the same active provider', async () => {
    modelMocks.listProviderModels
      .mockRejectedValueOnce(new Error('Temporary OpenAI error'))
      .mockResolvedValueOnce([OPENAI_MODEL]);
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);

    await finishModelDiscovery();
    // The error is on the key, which must change, not on the model
    expect(
      screen.getByText(
        'Couldn’t load models with this API key: Temporary OpenAI error',
      ),
    ).toBeVisible();
    expect(screen.getByLabelText('API key*')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(combobox('Model*')).not.toHaveAttribute('aria-invalid', 'true');
    // Retry is an action in the footer of the menu, not a button under the
    // field: the select still opens
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(combobox('Model*')).toBeEnabled();
    await openMenu(combobox('Model*'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await finishModelDiscovery();

    expect(modelMocks.listProviderModels).toHaveBeenCalledTimes(2);
    expect(modelMocks.listProviderModels).toHaveBeenLastCalledWith(
      'openai',
      'sk-project',
      expect.any(AbortSignal),
    );
    expect(screen.queryByText(/Couldn’t load models/)).not.toBeInTheDocument();
    await openMenu(combobox('Model*'));
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Refresh models' }),
    ).toBeVisible();
    await closeMenu(combobox('Model*'));
  });

  it('saves unrelated settings when provider discovery is unavailable', async () => {
    modelMocks.listProviderModels.mockRejectedValueOnce(
      new Error('Temporary OpenAI error'),
    );
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);

    await finishModelDiscovery();
    expect(screen.getByText(/Temporary OpenAI error/)).toBeVisible();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: 'Use the project editorial style.' } },
    );
    expect(saveButton('Agent behavior')).toBeEnabled();
    expect(saveButton('Agent behavior')).not.toHaveAttribute('aria-disabled');
    await clickSave('Agent behavior');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        additionalInstructions: 'Use the project editorial style.',
        model: PARAMETERS.model,
        openAiApiKey: PARAMETERS.openAiApiKey,
      }),
    );
  });

  it('saves empty instructions as an empty string', async () => {
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, additionalInstructions: 'Be brief.' },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: '' } },
    );
    await clickSave('Agent behavior');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ additionalInstructions: '' }),
    );
  });

  it('synchronizes external settings without overwriting local edits', () => {
    const { ctx } = createCtx();
    const { rerender } = render(<ConfigScreen ctx={ctx} />);

    rerender(
      <ConfigScreen
        ctx={
          createCtx({
            parameters: { ...PARAMETERS, openAiApiKey: 'sk-external' },
          }).ctx
        }
      />,
    );
    expect(screen.getByLabelText('API key*')).toHaveValue('sk-external');

    fireEvent.change(screen.getByLabelText('API key*'), {
      target: { value: 'sk-local-edit' },
    });
    rerender(
      <ConfigScreen
        ctx={
          createCtx({
            parameters: { ...PARAMETERS, openAiApiKey: 'sk-newer-external' },
          }).ctx
        }
      />,
    );

    expect(screen.getByLabelText('API key*')).toHaveValue('sk-local-edit');
  });

  it('validates only the selected provider inline', async () => {
    const { alert, ctx, updatePluginParameters } = createCtx({
      parameters: {},
    });
    render(<ConfigScreen ctx={ctx} />);

    await pickOption(combobox('Provider'), 'Anthropic');
    fireEvent.click(saveButton('Model provider'));

    expect(screen.getByText('Enter an API key.')).toBeVisible();
    expect(screen.getByLabelText('API key*')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    // Without a key no model can be picked: only the key has an error, and
    // the hint of the model says why it is empty
    expect(screen.queryByText('Select a model.')).toBeNull();
    expect(
      screen.getByText('Add an API key to load the models.'),
    ).toBeVisible();
    expect(screen.getAllByText('Enter an API key.')).toHaveLength(1);
    expect(updatePluginParameters).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('renders the access fields in the required order', async () => {
    const { ctx } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    // After the first topic, each topic is a section under its title
    const section = screen
      .getByRole('heading', { name: 'Access' })
      .closest('.Page__content__section');
    expect(section).not.toBeNull();
    expect(Array.from(section?.querySelectorAll('input') ?? [])).toEqual([
      screen.getByRole('checkbox', { name: 'Read-only mode' }),
      screen.getByRole('checkbox', { name: 'Show in record sidebars' }),
      combobox(ROLES_LABEL),
    ]);
    // No titled card around a topic: the host draws its own sections
    expect(document.querySelector('.Page__group')).toBeNull();
    // Each topic is a form, with the Save of its own values after its fields
    for (const name of [
      'Model provider',
      'Agent behavior',
      'Access',
    ] as const) {
      const form = settingsForm(name);
      expect(form.tagName).toBe('FORM');
      expect(form.lastElementChild).toContainElement(saveButton(name));
    }
    expect(section).toContainElement(settingsForm('Access'));
    expect(
      screen.getByText(
        'Project owners always have access. Roles you create later must be added here.',
      ),
    ).toBeVisible();
    // The first topic has no title: the host draws "Plugin settings" above
    // the frame
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Agent behavior', 'Access']);
  });

  it('shows every current role as an unsaved first-run draft', async () => {
    cmaMocks.listRoles.mockResolvedValue([
      { id: 'account_role', name: 'Project owner' },
      { id: 'editor-role', name: 'Editor' },
      { id: 'reviewer-role', name: 'Reviewer' },
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, allowedRoleIds: null },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    expect(chosenRoles()).toEqual(['Editor', 'Reviewer']);
    // Save is on before any edit: the hint says why
    expect(
      screen.getByText(
        'Project owners always have access. These roles aren’t saved yet: save to confirm them.',
      ),
    ).toBeVisible();
    expect(saveButton('Access')).toBeEnabled();
    expect(saveButton('Access')).not.toHaveAttribute('aria-disabled');
    expect(cmaMocks.buildClient).toHaveBeenCalledWith({
      apiToken: 'current-user-token',
      environment: 'primary',
      baseUrl: 'https://site-api.example.com',
    });

    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedRoleIds: ['editor-role', 'reviewer-role'],
      }),
    );
  });

  it('saves explicit role subsets and does not opt new roles in', async () => {
    cmaMocks.listRoles.mockResolvedValue([
      { id: 'new-role', name: 'A newly created role' },
      { id: 'editor-role', name: 'Editor' },
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, allowedRoleIds: ['editor-role'] },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    expect(chosenRoles()).toEqual(['Editor']);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ allowedRoleIds: ['editor-role'] }),
    );
  });

  it('adds a role picked from the role list', async () => {
    cmaMocks.listRoles.mockResolvedValue([
      { id: 'new-role', name: 'A newly created role' },
      { id: 'editor-role', name: 'Editor' },
    ]);
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, allowedRoleIds: ['editor-role'] },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    await pickOption(combobox(ROLES_LABEL), 'A newly created role');
    expect(chosenRoles()).toEqual(['Editor', 'A newly created role']);
    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ allowedRoleIds: ['editor-role', 'new-role'] }),
    );
  });

  it('supports explicitly clearing every collaborator role', async () => {
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    fireEvent.click(removeButtonOf('Editor'));
    fireEvent.click(removeButtonOf('Reviewer'));
    expect(chosenRoles()).toEqual([]);
    // The empty list is a state: only project owners can use the agent, as
    // the hint says. The placeholder says what to pick.
    expect(screen.getByText('Pick roles')).toBeVisible();
    expect(
      screen.getByText(
        'Project owners always have access. Roles you create later must be added here.',
      ),
    ).toBeVisible();
    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ allowedRoleIds: [] }),
    );
  });

  it('preserves deleted role IDs as removable fallback selections', async () => {
    const { ctx, updatePluginParameters } = createCtx({
      parameters: {
        ...PARAMETERS,
        allowedRoleIds: ['editor-role', 'removed-role'],
      },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    expect(chosenRoles()).toEqual([
      'Editor',
      'Unavailable role (removed-role)',
    ]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedRoleIds: ['editor-role', 'removed-role'],
      }),
    );

    fireEvent.click(removeButtonOf('Unavailable role (removed-role)'));
    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenLastCalledWith(
      expect.objectContaining({ allowedRoleIds: ['editor-role'] }),
    );
  });

  it('keeps role permissions unchanged when loading fails and retries inline', async () => {
    cmaMocks.listRoles.mockRejectedValueOnce(new Error('Temporary CMA error'));
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, allowedRoleIds: ['editor-role'] },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    // A plain sentence: the response of the API stays out of the page, and
    // a saved role is no "unavailable" role while the list is unknown
    expect(screen.getByText('Couldn’t load the project roles.')).toBeVisible();
    expect(screen.queryByText(/Temporary CMA error/)).not.toBeInTheDocument();
    expect(combobox(ROLES_LABEL)).toHaveAttribute('aria-invalid', 'true');
    expect(combobox(ROLES_LABEL)).toBeDisabled();
    expect(screen.getByText('editor-role')).toBeVisible();
    expect(screen.queryByText(/Unavailable role/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Access');
    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ allowedRoleIds: ['editor-role'] }),
    );

    cmaMocks.listRoles.mockResolvedValueOnce([
      { id: 'editor-role', name: 'Editor' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await finishRoleDiscovery();

    expect(cmaMocks.listRoles).toHaveBeenCalledTimes(2);
    expect(combobox(ROLES_LABEL)).toBeEnabled();
    expect(chosenRoles()).toEqual(['Editor']);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('does not request or edit the complete role list without user-management permission', async () => {
    const { ctx, updatePluginParameters } = createCtx({
      canManageUsers: false,
      parameters: { ...PARAMETERS, allowedRoleIds: ['editor-role'] },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishRoleDiscovery();

    expect(cmaMocks.buildClient).not.toHaveBeenCalled();
    expect(cmaMocks.listRoles).not.toHaveBeenCalled();
    // The role names can't load: the list would show bare IDs, so it stays
    // out, and the saved roles stay as they are
    expect(screen.queryByText(ROLES_LABEL)).not.toBeInTheDocument();
    expect(screen.queryByText('editor-role')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Access');
    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({ allowedRoleIds: ['editor-role'] }),
    );
  });

  it('disables every editable field for read-only roles', () => {
    const { ctx } = createCtx({
      canEditSchema: false,
      canManageUsers: false,
    });
    render(<ConfigScreen ctx={ctx} />);

    const notice = screen.getByText('You can only view these settings');
    expect(notice).toBeVisible();
    expect(notice.closest('.Callout')).toHaveTextContent(
      'Ask a project admin if something needs to change.',
    );
    expect(combobox('Provider')).toBeDisabled();
    expect(screen.getByLabelText('API key*')).toBeDisabled();
    expect(combobox('Model*')).toBeDisabled();
    expect(combobox('Reasoning effort')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Fast mode' })).toBeDisabled();
    // The instructions stay readable and copyable: read-only, not disabled
    const instructions = screen.getByRole('textbox', {
      name: 'Additional instructions',
    });
    expect(instructions).toHaveAttribute('readonly');
    expect(instructions).toBeEnabled();
    instructions.focus();
    expect(instructions).toHaveFocus();
    expect(
      screen.getByRole('checkbox', { name: 'Read-only mode' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('checkbox', { name: 'Show in record sidebars' }),
    ).toBeDisabled();
    expect(screen.queryByText(ROLES_LABEL)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Save' })).toHaveLength(0);
  });

  it('saves only the values of its own group, and keeps the edits of the others', async () => {
    const { ctx, updatePluginParameters } = createCtx();
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: 'Use sentence case.' } },
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    // Each group with changes can save; a group without them says why not
    expect(saveButton('Agent behavior')).not.toHaveAttribute('aria-disabled');
    expect(saveButton('Access')).not.toHaveAttribute('aria-disabled');
    expect(saveButton('Model provider')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await clickSave('Access');

    expect(updatePluginParameters).toHaveBeenCalledOnce();
    expect(updatePluginParameters).toHaveBeenCalledWith(
      expect.objectContaining({
        readOnly: true,
        additionalInstructions: PARAMETERS.additionalInstructions,
      }),
    );
    // The instructions are still an unsaved edit
    expect(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
    ).toHaveValue('Use sentence case.');
    expect(saveButton('Access')).toHaveAttribute('aria-disabled', 'true');
    expect(saveButton('Agent behavior')).not.toHaveAttribute('aria-disabled');

    // The next save starts from what the first one saved
    await clickSave('Agent behavior');
    expect(updatePluginParameters).toHaveBeenLastCalledWith(
      expect.objectContaining({
        readOnly: true,
        additionalInstructions: 'Use sentence case.',
      }),
    );
  });

  it('saves the first-run role selection with the first save of any group', async () => {
    const { ctx, updatePluginParameters } = createCtx({
      parameters: { ...PARAMETERS, allowedRoleIds: null },
    });
    render(<ConfigScreen ctx={ctx} />);
    await finishModelDiscovery();
    await finishRoleDiscovery();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: 'Be brief.' } },
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    await clickSave('Agent behavior');

    // The roles field shows every role as allowed: the first save keeps it
    // so, and leaves the other access edits unsaved
    expect(updatePluginParameters).toHaveBeenLastCalledWith(
      expect.objectContaining({
        additionalInstructions: 'Be brief.',
        allowedRoleIds: ['editor-role', 'reviewer-role'],
        readOnly: PARAMETERS.readOnly,
      }),
    );
    expect(chosenRoles()).toEqual(['Editor', 'Reviewer']);
    expect(
      screen.getByRole('checkbox', { name: 'Read-only mode' }),
    ).toBeChecked();
    expect(saveButton('Access')).not.toHaveAttribute('aria-disabled');

    // With the read-only edit undone, the access has nothing left to save
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read-only mode' }));
    expect(saveButton('Access')).toHaveAttribute('aria-disabled', 'true');
  });

  it('takes settings saved elsewhere into the groups without local edits', () => {
    const { ctx } = createCtx();
    const { rerender } = render(<ConfigScreen ctx={ctx} />);

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
      { target: { value: 'A local edit.' } },
    );
    rerender(
      <ConfigScreen
        ctx={
          createCtx({
            parameters: {
              ...PARAMETERS,
              openAiApiKey: 'sk-external',
              additionalInstructions: 'An external edit.',
            },
          }).ctx
        }
      />,
    );

    expect(screen.getByLabelText('API key*')).toHaveValue('sk-external');
    expect(
      screen.getByRole('textbox', { name: 'Additional instructions' }),
    ).toHaveValue('A local edit.');
  });
});
