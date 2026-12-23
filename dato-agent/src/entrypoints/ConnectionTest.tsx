import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import CodeSnippet from 'datocms-react-ui/CodeSnippet';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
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
  activeApiKey,
  activeModel,
  type EndpointCapabilities,
  endpointAddress,
  endpointCapabilities,
  withEndpointCapabilities,
} from '../lib/config';
import { explainUnreachableGateway, isGatewayProvider } from '../lib/gateways';
import { formatTokenCount } from '../lib/providerModels';

/** The props of the fields of a provider that is called as an endpoint */
export type EndpointFieldsProps = {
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

const STEP_LABELS: Record<EndpointTestStep, string> = {
  connect: 'Checking the URL, the key and the model…',
  features: 'Checking the optional features…',
  tools: 'Checking tool use…',
  tool_result: 'Checking tool use…',
};

function connectionOf(config: AgentConfig): EndpointConnection | undefined {
  const address = endpointAddress(config);
  return address && { ...address, apiKey: activeApiKey(config) };
}

function connectionKey(config: AgentConfig): string {
  return JSON.stringify([
    config.provider,
    connectionOf(config),
    activeModel(config),
  ]);
}

/** The proxy runs on a server: it can't reach the user's own computer */
export function corsProxyError(config: AgentConfig): string | undefined {
  return config.customEndpointUseCorsProxy &&
    isLocalUrl(config.customEndpointUrl)
    ? 'The proxy can’t reach a URL on your computer. Turn it off.'
    : undefined;
}

/** The first problem with the values of the fields, before any request */
export function endpointFieldsError(config: AgentConfig): string | undefined {
  const isCustom = config.provider === 'anthropic-compatible';
  return (
    (isCustom
      ? (parseEndpointUrl(config.customEndpointUrl).error ??
        corsProxyError(config))
      : undefined) ??
    (activeApiKey(config).trim() ? undefined : 'Enter an API key.') ??
    (activeModel(config).trim()
      ? undefined
      : isCustom
        ? 'Enter a model ID.'
        : 'Select a model.')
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

/** Tests the endpoint of the settings, which they need before they save */
export default function ConnectionTest({
  canEdit,
  config,
  documentedLimit,
  isModelUnlisted,
  saving,
  setAttempted,
  setConfig,
}: Omit<EndpointFieldsProps, 'attempted'> & {
  /** The loaded model list lacks the model: the select doesn't show it */
  isModelUnlisted?: boolean;
  /** The output limit of the model in the list of its gateway */
  documentedLimit?: number;
}) {
  const [testState, setTestState] = useState<TestState>();
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const key = connectionKey(config);
  const currentTest = testState?.key === key ? testState : undefined;
  const testing = currentTest?.step !== undefined;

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

  const runTest = async () => {
    setAttempted(true);
    const connection = connectionOf(config);
    if (!connection || endpointFieldsError(config) || isModelUnlisted) {
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setTestState({ key, step: 'connect' });
    try {
      const result = await testEndpoint(
        connection,
        activeModel(config),
        controller.signal,
        (step) => {
          if (!controller.signal.aborted) {
            setTestState({ key, step });
          }
        },
        documentedLimit,
      );
      if (
        !result.ok &&
        result.unreachable &&
        isGatewayProvider(config.provider)
      ) {
        result.message = await explainUnreachableGateway(
          config.provider,
          connection.apiKey,
          controller.signal,
        );
      }
      if (controller.signal.aborted) {
        return;
      }
      setTestState(result.ok ? undefined : { key, failure: result });
      setConfig((current) =>
        connectionKey(current) === key
          ? withEndpointCapabilities(
              current,
              result.ok ? result.capabilities : null,
            )
          : current,
      );
    } catch {
      // Only an abort rejects: other values replaced the tested ones.
    }
  };

  const failure = currentTest?.failure;
  const capabilities = endpointCapabilities(config);
  // Only the host of a custom endpoint is the admin's to fix
  const preflightConnection =
    failure?.unreachable &&
    config.provider === 'anthropic-compatible' &&
    !config.customEndpointUseCorsProxy
      ? connectionOf(config)
      : undefined;

  return (
    <>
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
      {capabilities && !testing && (
        <Callout tone="success" title="Connection test passed">
          {capabilitiesSummary(capabilities)}
        </Callout>
      )}
      {failure && (
        <Callout tone="danger" title="Connection test failed">
          {failure.message}
        </Callout>
      )}
      {preflightConnection && (
        <FieldWrapper hint="Run this from your network. It must answer with a 2xx status and an Access-Control-Allow-Origin header.">
          <CodeSnippet
            code={preflightCommand(preflightConnection, window.location.origin)}
            ariaLabel="Command that checks CORS"
          />
        </FieldWrapper>
      )}
    </>
  );
}
