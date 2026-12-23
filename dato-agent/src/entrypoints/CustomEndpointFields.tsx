import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import CodeSnippet from 'datocms-react-ui/CodeSnippet';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import PasswordInput from 'datocms-react-ui/PasswordInput';
import RadioGroupInput from 'datocms-react-ui/RadioGroupInput';
import StringInput from 'datocms-react-ui/StringInput';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type EndpointConnection,
  type EndpointTestResult,
  type EndpointTestStep,
  isLocalUrl,
  parseEndpointUrl,
  preflightCommand,
  testEndpoint,
} from '../lib/anthropicCompatible';
import {
  type AgentConfig,
  ENDPOINT_AUTH_HEADERS,
  type EndpointCapabilities,
  withCustomEndpoint,
} from '../lib/config';
import { formatTokenCount } from '../lib/providerModels';

type Props = {
  /** Show the errors of the fields: a save or a test was attempted */
  attempted: boolean;
  canEdit: boolean;
  config: AgentConfig;
  /** The settings save now */
  saving: boolean;
  setAttempted: (attempted: boolean) => void;
  setConfig: Dispatch<SetStateAction<AgentConfig>>;
};

type TestState = {
  /** The connection this state is about: it is stale for any other one */
  key: string;
  step?: EndpointTestStep;
  failure?: Extract<EndpointTestResult, { ok: false }>;
};

const AUTH_HEADER_OPTIONS = ENDPOINT_AUTH_HEADERS.map((value) => ({
  value,
  label: value === 'bearer' ? 'Authorization: Bearer' : 'x-api-key',
}));

const STEP_LABELS: Record<EndpointTestStep, string> = {
  connect: 'Checking the URL, the key and the model…',
  features: 'Checking the optional features…',
  tools: 'Checking tool use…',
  tool_result: 'Checking tool use…',
};

function connectionOf(config: AgentConfig): EndpointConnection {
  return {
    baseUrl: config.customEndpointUrl,
    apiKey: config.customEndpointApiKey,
    authHeader: config.customEndpointAuthHeader,
    useCorsProxy: config.customEndpointUseCorsProxy,
  };
}

function connectionKey(config: AgentConfig): string {
  return JSON.stringify([connectionOf(config), config.customEndpointModel]);
}

/** The proxy runs on a server: it can't reach the user's own computer */
function corsProxyError(config: AgentConfig): string | undefined {
  return config.customEndpointUseCorsProxy &&
    isLocalUrl(config.customEndpointUrl)
    ? 'The proxy can’t reach a URL on your computer. Turn it off.'
    : undefined;
}

/** The first problem with the values of the fields, before any request */
export function customEndpointFieldsError(
  config: AgentConfig,
): string | undefined {
  return (
    parseEndpointUrl(config.customEndpointUrl).error ??
    corsProxyError(config) ??
    (config.customEndpointApiKey.trim() ? undefined : 'Enter an API key.') ??
    (config.customEndpointModel.trim() ? undefined : 'Enter a model ID.')
  );
}

function capabilitiesSummary(capabilities: EndpointCapabilities): string {
  const extras = [
    capabilities.reasoning && 'reasoning effort',
    capabilities.promptCaching && 'prompt caching',
  ].filter(Boolean);
  return `Streaming and tool use work, with up to ${formatTokenCount(
    capabilities.maxOutputTokens,
  )} output tokens. ${
    extras.length > 0
      ? `It also accepts ${extras.join(' and ')}.`
      : 'It accepts neither reasoning effort nor prompt caching.'
  } How well this model works with DatoCMS isn’t tested.`;
}

/** The settings of an Anthropic-compatible endpoint, with its connection test */
export default function CustomEndpointFields({
  attempted,
  canEdit,
  config,
  saving,
  setAttempted,
  setConfig,
}: Props) {
  const [testState, setTestState] = useState<TestState>();
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const key = connectionKey(config);
  const currentTest = testState?.key === key ? testState : undefined;
  const testing = currentTest?.step !== undefined;
  const disabled = !canEdit || saving;

  // A test of other values is of no use, and it costs tokens. Its state goes
  // too, or the button would stay busy when the tested values come back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: The key is the trigger.
  useEffect(
    () => () => {
      controllerRef.current?.abort();
      setTestState((state) => (state?.step ? undefined : state));
    },
    [key],
  );

  const change = (changes: Parameters<typeof withCustomEndpoint>[1]) =>
    setConfig((current) => withCustomEndpoint(current, changes));

  const runTest = async () => {
    setAttempted(true);
    if (customEndpointFieldsError(config)) {
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setTestState({ key, step: 'connect' });
    try {
      const result = await testEndpoint(
        connectionOf(config),
        config.customEndpointModel,
        controller.signal,
        (step) => {
          if (!controller.signal.aborted) {
            setTestState({ key, step });
          }
        },
      );
      if (controller.signal.aborted) {
        return;
      }
      setTestState(result.ok ? undefined : { key, failure: result });
      setConfig((current) =>
        connectionKey(current) === key
          ? {
              ...current,
              customEndpointCapabilities: result.ok
                ? result.capabilities
                : null,
            }
          : current,
      );
    } catch {
      // Only an abort rejects: other values replaced the tested ones.
    }
  };

  const failure = currentTest?.failure;

  return (
    <>
      <FieldWrapper
        label="Endpoint URL"
        required
        hint="The base URL, without /v1/messages. Messages and project content are sent to this host."
        error={
          attempted
            ? parseEndpointUrl(config.customEndpointUrl).error
            : undefined
        }
      >
        <StringInput
          value={config.customEndpointUrl}
          placeholder="https://llm.example.com/anthropic"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => change({ customEndpointUrl: value ?? '' })}
        />
      </FieldWrapper>
      <FieldWrapper
        hint="Only for a public host that doesn’t allow browser requests (CORS). The API key, messages and project content then pass through DatoCMS’ proxy, which has no uptime guarantee."
        error={corsProxyError(config)}
      >
        <SwitchInput
          label="Use the DatoCMS CORS proxy"
          value={config.customEndpointUseCorsProxy}
          disabled={disabled}
          onChange={(value) =>
            change({ customEndpointUseCorsProxy: value ?? false })
          }
        />
      </FieldWrapper>
      {/* The proxy lets only the Authorization header through */}
      {!config.customEndpointUseCorsProxy && (
        <FieldWrapper label="API key header">
          <RadioGroupInput
            value={config.customEndpointAuthHeader}
            options={AUTH_HEADER_OPTIONS}
            disabled={disabled}
            onChange={(value) => {
              const authHeader = ENDPOINT_AUTH_HEADERS.find(
                (candidate) => candidate === value,
              );
              if (authHeader) {
                change({ customEndpointAuthHeader: authHeader });
              }
            }}
          />
        </FieldWrapper>
      )}
      <FieldWrapper
        label="API key"
        required
        hint="Saved in the plugin settings and used by the browser of everyone who uses the agent."
        error={
          attempted && !config.customEndpointApiKey.trim()
            ? 'Enter an API key.'
            : undefined
        }
      >
        <PasswordInput
          value={config.customEndpointApiKey}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => change({ customEndpointApiKey: value ?? '' })}
        />
      </FieldWrapper>
      <FieldWrapper
        label="Model ID"
        required
        hint="Exactly as the endpoint names it."
        error={
          attempted && !config.customEndpointModel.trim()
            ? 'Enter a model ID.'
            : undefined
        }
      >
        <StringInput
          value={config.customEndpointModel}
          placeholder="vendor/model-name"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => change({ customEndpointModel: value ?? '' })}
        />
      </FieldWrapper>
      {canEdit && (
        <FieldWrapper
          hint={
            currentTest?.step
              ? STEP_LABELS[currentTest.step]
              : 'Sends a few short requests, with no project data. Required before you save.'
          }
        >
          <Button
            label="Test connection"
            busy={testing}
            disabled={saving}
            onClick={() => {
              void runTest();
            }}
          />
        </FieldWrapper>
      )}
      {/* The callouts below announce the result themselves */}
      <span className="visually-hidden" role="status">
        {testing ? 'Testing the connection…' : ''}
      </span>
      {config.customEndpointCapabilities && !testing && (
        <Callout tone="success" title="Connection test passed">
          {capabilitiesSummary(config.customEndpointCapabilities)}
        </Callout>
      )}
      {failure && (
        <Callout tone="danger" title="Connection test failed">
          {failure.message}
        </Callout>
      )}
      {failure?.unreachable && !config.customEndpointUseCorsProxy && (
        <FieldWrapper hint="Run this from your network. It must answer with a 2xx status and an Access-Control-Allow-Origin header.">
          <CodeSnippet
            code={preflightCommand(
              connectionOf(config),
              window.location.origin,
            )}
            ariaLabel="Command that checks CORS"
          />
        </FieldWrapper>
      )}
    </>
  );
}
