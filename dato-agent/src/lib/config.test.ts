import { describe, expect, it } from 'vitest';
import {
  type AgentConfig,
  ANTHROPIC_REASONING_EFFORTS,
  activeApiKey,
  activeEndpoint,
  activeFastMode,
  activeModel,
  activeModelMaxOutputTokens,
  activeReasoningEffort,
  DEFAULT_CONFIG,
  diagnosticConfiguration,
  normalizeConfig,
  providerLabel,
  REASONING_EFFORTS,
  serializeConfig,
  withActiveApiKey,
  withActiveFastMode,
  withActiveModel,
  withActiveReasoningEffort,
} from './config';

describe('normalizeConfig', () => {
  it('returns safe OpenAI defaults for missing parameters', () => {
    expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG);
  });

  it('keeps legacy OpenAI configuration active and unchanged', () => {
    expect(
      normalizeConfig({
        openAiApiKey: '  sk-project  ',
        model: '  custom-model ',
        reasoningEffort: 'max',
        additionalInstructions: 2,
        enableRecordSidebar: false,
        defaultSidebarWidth: 2_000,
      }),
    ).toEqual({
      ...DEFAULT_CONFIG,
      provider: 'openai',
      openAiApiKey: 'sk-project',
      model: 'custom-model',
      reasoningEffort: 'max',
      enableRecordSidebar: false,
    });
  });

  it('normalizes Anthropic configuration and provider aliases', () => {
    expect(
      normalizeConfig({
        provider: ' Claude ',
        anthropicApiKey: '  sk-ant-project  ',
        anthropicModel: '  claude-sonnet-5 ',
        anthropicModelMaxOutputTokens: 128_000,
        anthropicReasoningEffort: 'xhigh',
        anthropicFastMode: true,
      }),
    ).toMatchObject({
      provider: 'anthropic',
      anthropicApiKey: 'sk-ant-project',
      anthropicModel: 'claude-sonnet-5',
      anthropicModelMaxOutputTokens: 128_000,
      anthropicReasoningEffort: 'xhigh',
      anthropicFastMode: true,
    });

    expect(normalizeConfig({ provider: 'ChatGPT' }).provider).toBe('openai');
    expect(normalizeConfig({ provider: 'unknown' }).provider).toBe('openai');
  });

  it('keeps the key, model and test of each gateway apart', () => {
    const capabilities = {
      maxOutputTokens: 64_000,
      reasoning: true,
      promptCaching: false,
    };
    const config = normalizeConfig({
      provider: 'vercel',
      gateways: {
        vercel: { apiKey: ' vck_1 ', model: 'a/b', capabilities },
        openrouter: { apiKey: 'sk-or-1', model: 7 },
      },
    });
    expect(activeApiKey(config)).toBe('vck_1');
    expect(activeModel(config)).toBe('a/b');
    expect(activeEndpoint(config)).toEqual({
      baseUrl: 'https://ai-gateway.vercel.sh',
      authHeader: 'bearer',
      useCorsProxy: false,
      capabilities,
    });

    const other: AgentConfig = { ...config, provider: 'openrouter' };
    expect(activeApiKey(other)).toBe('sk-or-1');
    expect(activeModel(other)).toBe('');
    expect(activeEndpoint(other)).toBeUndefined();

    // Another model needs another test, and the other gateway keeps its own
    const changed = withActiveModel(config, 'a/c');
    expect(changed.gateways.vercel).toEqual({
      apiKey: 'vck_1',
      model: 'a/c',
      capabilities: null,
    });
    expect(changed.gateways.openrouter).toEqual(config.gateways.openrouter);

    const diagnostics = JSON.stringify(diagnosticConfiguration(config));
    expect(diagnostics).not.toContain('vck_1');
    expect(diagnostics).not.toContain('sk-or-1');
  });

  it('normalizes a custom endpoint, and drops an unusable test result', () => {
    const saved = {
      provider: 'anthropic-compatible',
      customEndpointUrl: ' https://llm.example.com/anthropic ',
      customEndpointApiKey: ' gateway-key ',
      customEndpointAuthHeader: 'x-api-key',
      customEndpointUseCorsProxy: true,
      customEndpointModel: ' vendor/model ',
      customEndpointCapabilities: { maxOutputTokens: 16_000, reasoning: true },
    };
    expect(normalizeConfig(saved)).toMatchObject({
      provider: 'anthropic-compatible',
      customEndpointUrl: 'https://llm.example.com/anthropic',
      customEndpointApiKey: 'gateway-key',
      customEndpointAuthHeader: 'x-api-key',
      customEndpointUseCorsProxy: true,
      customEndpointModel: 'vendor/model',
      customEndpointCapabilities: {
        maxOutputTokens: 16_000,
        reasoning: true,
        promptCaching: false,
      },
    });
    expect(
      normalizeConfig({
        ...saved,
        customEndpointAuthHeader: 'cookie',
        customEndpointUseCorsProxy: 'yes',
        customEndpointCapabilities: { maxOutputTokens: 0, reasoning: true },
      }),
    ).toMatchObject({
      customEndpointAuthHeader: 'bearer',
      customEndpointUseCorsProxy: false,
      customEndpointCapabilities: null,
    });
  });

  it('falls back when either provider effort is unsupported', () => {
    expect(
      normalizeConfig({
        reasoningEffort: 'extreme',
        anthropicModelMaxOutputTokens: -1,
        anthropicReasoningEffort: 'none',
      }),
    ).toMatchObject({
      reasoningEffort: DEFAULT_CONFIG.reasoningEffort,
      anthropicModelMaxOutputTokens: null,
      anthropicReasoningEffort: DEFAULT_CONFIG.anthropicReasoningEffort,
    });
  });

  it('normalizes permissions with fail-closed defaults and stable role IDs', () => {
    expect(
      normalizeConfig({
        readOnly: true,
        allowedRoleIds: [
          ' reviewer-role ',
          'editor-role',
          'reviewer-role',
          '',
          123,
        ],
      }),
    ).toMatchObject({
      readOnly: true,
      allowedRoleIds: ['editor-role', 'reviewer-role'],
    });

    expect(
      normalizeConfig({ readOnly: 'true', allowedRoleIds: 'editor-role' }),
    ).toMatchObject({
      readOnly: false,
      allowedRoleIds: null,
    });
    expect(normalizeConfig({ allowedRoleIds: [] }).allowedRoleIds).toEqual([]);
  });

  it('uses the documented provider effort sets', () => {
    expect(REASONING_EFFORTS).toEqual([
      'none',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
    expect(ANTHROPIC_REASONING_EFFORTS).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it('reads and updates only the active provider values', () => {
    const anthropic = normalizeConfig({
      provider: 'anthropic',
      openAiApiKey: 'sk-openai',
      model: 'gpt-5.6-terra',
      reasoningEffort: 'medium',
      openAiFastMode: true,
      anthropicApiKey: 'sk-ant-old',
      anthropicModel: 'claude-opus-4-6',
      anthropicModelMaxOutputTokens: 64_000,
      anthropicReasoningEffort: 'max',
      anthropicFastMode: false,
    });

    expect(providerLabel(anthropic.provider)).toBe('Anthropic (Claude)');
    expect(activeApiKey(anthropic)).toBe('sk-ant-old');
    expect(activeModel(anthropic)).toBe('claude-opus-4-6');
    expect(activeModelMaxOutputTokens(anthropic)).toBe(64_000);
    expect(activeReasoningEffort(anthropic)).toBe('max');
    expect(activeFastMode(anthropic)).toBe(false);

    const updated = withActiveFastMode(
      withActiveReasoningEffort(
        withActiveModel(
          withActiveApiKey(anthropic, 'sk-ant-new'),
          'claude-new',
          128_000,
        ),
        'low',
      ),
      true,
    );
    expect(updated).toMatchObject({
      openAiApiKey: 'sk-openai',
      model: 'gpt-5.6-terra',
      reasoningEffort: 'medium',
      openAiFastMode: true,
      anthropicApiKey: 'sk-ant-new',
      anthropicModel: 'claude-new',
      anthropicModelMaxOutputTokens: 128_000,
      anthropicReasoningEffort: 'low',
      anthropicFastMode: true,
    });
    expect(activeFastMode(updated)).toBe(true);
    expect(withActiveReasoningEffort(updated, 'none')).toBe(updated);
  });

  it('preserves unrelated and inactive-provider parameters on save', () => {
    const serialized = serializeConfig(
      { unrelated: 'keep me', defaultSidebarWidth: 720 },
      {
        ...DEFAULT_CONFIG,
        provider: 'anthropic',
        openAiApiKey: 'sk-openai',
        model: 'gpt-5.6-sol',
        openAiFastMode: true,
        anthropicApiKey: 'sk-ant-project',
        anthropicModel: 'claude-sonnet-5',
        anthropicModelMaxOutputTokens: 128_000,
        anthropicFastMode: true,
        readOnly: true,
        allowedRoleIds: ['reviewer-role', 'editor-role', 'editor-role'],
      },
    );

    expect(serialized).toMatchObject({
      unrelated: 'keep me',
      provider: 'anthropic',
      openAiApiKey: 'sk-openai',
      model: 'gpt-5.6-sol',
      openAiFastMode: true,
      anthropicApiKey: 'sk-ant-project',
      anthropicModel: 'claude-sonnet-5',
      anthropicModelMaxOutputTokens: 128_000,
      anthropicFastMode: true,
      readOnly: true,
      allowedRoleIds: ['editor-role', 'reviewer-role'],
    });
    expect(serialized).not.toHaveProperty('defaultSidebarWidth');
  });
});
