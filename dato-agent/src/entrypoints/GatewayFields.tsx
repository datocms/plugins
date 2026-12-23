import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import PasswordInput from 'datocms-react-ui/PasswordInput';
import SelectInput, {
  closeSelectMenu,
  SelectMenuAction,
} from 'datocms-react-ui/SelectInput';
import { useEffect, useState } from 'react';
import { RetryIcon } from '../icons';
import { withGateway } from '../lib/config';
import {
  GATEWAYS,
  type GatewayModel,
  type GatewayProvider,
  listGatewayModels,
} from '../lib/gateways';
import ConnectionTest, { type EndpointFieldsProps } from './ConnectionTest';

type ModelList = {
  models: GatewayModel[];
  status: 'loading' | 'loaded' | 'failed';
};

/** The models of a gateway, which need no API key */
function useGatewayModels(
  provider: GatewayProvider,
): ModelList & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<ModelList>({
    models: [],
    status: 'loading',
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: A new attempt loads the list again.
  useEffect(() => {
    const controller = new AbortController();
    setList({ models: [], status: 'loading' });
    listGatewayModels(provider, controller.signal)
      .then((models) => ({ models, status: 'loaded' as const }))
      .catch(() => ({ models: [], status: 'failed' as const }))
      .then((next) => {
        if (!controller.signal.aborted) {
          setList(next);
        }
      });
    return () => controller.abort();
  }, [provider, attempt]);

  return { ...list, retry: () => setAttempt((count) => count + 1) };
}

/** The recommended models, then all the others */
function modelOptions(models: readonly GatewayModel[]) {
  const options = (recommended: boolean) =>
    models
      .filter((model) => model.recommended === recommended)
      .map(({ id, label }) => ({ value: id, label }));
  return [
    { label: 'Recommended', options: options(true) },
    { label: 'Other models', options: options(false) },
  ].filter((group) => group.options.length > 0);
}

/** The settings of a gateway: its key and model, with the connection test */
export default function GatewayFields({
  provider,
  ...props
}: EndpointFieldsProps & { provider: GatewayProvider }) {
  const { attempted, canEdit, config, saving, setConfig } = props;
  const { name, apiKeyDocs, apiKeyPlaceholder } = GATEWAYS[provider];
  const { apiKey, model } = config.gateways[provider];
  const { models, status, retry } = useGatewayModels(provider);
  const disabled = !canEdit || saving;

  const change = (changes: Parameters<typeof withGateway>[2]) =>
    setConfig((current) => withGateway(current, provider, changes));

  // The first model of the list is the recommended default
  const defaultModel = models[0]?.id;
  useEffect(() => {
    if (defaultModel) {
      setConfig((current) =>
        current.gateways[provider].model
          ? current
          : withGateway(current, provider, { model: defaultModel }),
      );
    }
  }, [defaultModel, provider, setConfig]);

  return (
    <>
      <FieldWrapper
        label="API key"
        required
        hint={`Saved in the plugin settings and used by the browser of everyone who uses the agent. Messages and project content go to ${name} and to the provider of the model.`}
        docs={apiKeyDocs}
        error={attempted && !apiKey.trim() ? 'Enter an API key.' : undefined}
      >
        <PasswordInput
          value={apiKey}
          placeholder={apiKeyPlaceholder}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => change({ apiKey: value ?? '' })}
        />
      </FieldWrapper>
      <FieldWrapper
        label="Model"
        required
        hint="Only the models that can use tools, which the agent needs."
        error={
          status === 'failed'
            ? `Couldn’t load the models of ${name}. Retry from the menu.`
            : attempted && !model
              ? 'Select a model.'
              : undefined
        }
      >
        <SelectInput
          value={model || null}
          options={modelOptions(models)}
          // The saved model, before the list loads or once it left the list
          acceptValueNotIncludedInOptions={(value: string) => ({
            value,
            label: value,
          })}
          clearable={false}
          loading={status === 'loading'}
          disabled={disabled}
          menuFooter={
            status === 'loading' ? undefined : (
              <SelectMenuAction
                icon={<RetryIcon />}
                label={status === 'failed' ? 'Retry' : 'Refresh models'}
                onPick={() => {
                  // The options change: the menu closes first
                  closeSelectMenu();
                  retry();
                }}
              />
            )
          }
          onChange={(value) => {
            if (value && value !== model) {
              change({ model: value });
            }
          }}
        />
      </FieldWrapper>
      <ConnectionTest {...props} />
    </>
  );
}
