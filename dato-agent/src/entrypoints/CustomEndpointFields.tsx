import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import PasswordInput from 'datocms-react-ui/PasswordInput';
import RadioGroupInput from 'datocms-react-ui/RadioGroupInput';
import StringInput from 'datocms-react-ui/StringInput';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import { parseEndpointUrl } from '../lib/anthropicCompatible';
import { ENDPOINT_AUTH_HEADERS, withCustomEndpoint } from '../lib/config';
import ConnectionTest, {
  corsProxyError,
  type EndpointFieldsProps,
} from './ConnectionTest';

const AUTH_HEADER_OPTIONS = ENDPOINT_AUTH_HEADERS.map((value) => ({
  value,
  label: value === 'bearer' ? 'Authorization: Bearer' : 'x-api-key',
}));

/** The settings of an Anthropic-compatible endpoint, with its connection test */
export default function CustomEndpointFields(props: EndpointFieldsProps) {
  const { attempted, canEdit, config, saving, setConfig } = props;
  const disabled = !canEdit || saving;
  const { baseUrl, error: urlError } = parseEndpointUrl(
    config.customEndpointUrl,
  );
  const change = (changes: Parameters<typeof withCustomEndpoint>[1]) =>
    setConfig((current) => withCustomEndpoint(current, changes));

  return (
    <>
      <FieldWrapper
        label="Endpoint URL"
        required
        hint={`${
          baseUrl
            ? `Requests go to ${baseUrl}/v1/messages.`
            : 'Paste the full URL of the Messages endpoint, or its base URL.'
        } Messages and project content are sent to this host.`}
        error={attempted ? urlError : undefined}
      >
        <StringInput
          value={config.customEndpointUrl}
          placeholder="https://llm.example.com/v1/messages"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => change({ customEndpointUrl: value ?? '' })}
        />
      </FieldWrapper>
      <FieldWrapper
        hint="Only for a public host that doesn’t allow browser requests (CORS). The API key, messages and project content then pass through DatoCMS’ proxy, which has no uptime guarantee."
        docs={{
          label: 'About the DatoCMS CORS proxy',
          to: 'https://www.datocms.com/docs/plugin-sdk/cors-issues-for-datocms-plugins#datocms-cors-proxy-for-plugins',
        }}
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
      <ConnectionTest {...props} />
    </>
  );
}
