import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testEndpoint } from '../src/lib/anthropicCompatible';
import { GATEWAY_PROVIDERS, GATEWAYS } from '../src/lib/gateways';
import {
  type ForkedEnvironment,
  forkSeedEnvironment,
} from './lib/environments';
import { loadLiveEnv } from './lib/liveEnv';
import { runTask } from './lib/runTask';

const env = loadLiveEnv();

/** Free or cheap models. `E2E_<GATEWAY>_MODEL` picks another one. */
const MODELS = {
  vercel: process.env.E2E_VERCEL_MODEL ?? 'nvidia/nemotron-3.5-lightning-free',
  openrouter:
    process.env.E2E_OPENROUTER_MODEL ??
    'nvidia/nemotron-3-ultra-550b-a55b:free',
};

describe.each(GATEWAY_PROVIDERS)('live gateway: %s', (provider) => {
  const apiKey = env.gatewayApiKeys[provider];
  const isConfigured = Boolean(
    env.projectId && env.cmaToken && env.mcpAccessToken && apiKey,
  );

  describe.skipIf(!isConfigured)('with a key', () => {
    let fork: ForkedEnvironment;
    beforeAll(async () => {
      fork = await forkSeedEnvironment(env.cmaToken ?? '', provider);
    });
    afterAll(async () => {
      await fork?.destroy();
    });

    it('passes the connection test, then makes an approved change', async () => {
      const address = {
        baseUrl: GATEWAYS[provider].baseUrl,
        authHeader: 'bearer' as const,
        useCorsProxy: false,
      };
      const model = MODELS[provider];
      const test = await testEndpoint(
        { ...address, apiKey: apiKey ?? '' },
        model,
      );
      if (!test.ok) {
        throw new Error(`${test.step}: ${test.message}`);
      }

      const run = await runTask({
        label: provider,
        projectId: env.projectId ?? '',
        environment: fork.environment,
        message:
          'Create one draft Article titled "Live gateway test" with the body "Created by the live gateway test." Do not ask questions first.',
        config: {
          provider,
          apiKey,
          endpoint: { ...address, capabilities: test.capabilities },
          mcpAccessToken: env.mcpAccessToken ?? '',
          model,
          modelMaxOutputTokens: test.capabilities.maxOutputTokens,
          reasoningEffort: 'high',
        },
      });
      console.log(
        `${provider} ${model}: ${run.result.status}, ${run.approvals.length} approvals`,
        test.capabilities,
        run.result.error ?? run.text.slice(-300),
      );

      const articles = await fork.client.items.list({
        filter: {
          type: 'article',
          fields: { title: { eq: 'Live gateway test' } },
        },
        version: 'current',
      });
      expect(run.result.status).toBe('completed');
      expect(run.approvals.length).toBeGreaterThan(0);
      expect(articles).toHaveLength(1);
    });
  });
});
