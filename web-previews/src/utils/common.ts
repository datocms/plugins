import type {
  RenderItemFormOutletCtx,
  RenderItemFormSidebarCtx,
  RenderItemFormSidebarPanelCtx,
} from 'datocms-plugin-sdk';
import { useRef, useState } from 'react';
import {
  useDeepCompareCallback,
  useDeepCompareEffect,
  useDeepCompareMemo,
} from 'use-deep-compare';
import {
  type CustomHeader,
  type Frontend,
  isValidResponse,
  normalizeParameters,
  type Parameters,
  type PreviewLink,
} from '../types';
export type FrontendStatus =
  | { previewLinks: PreviewLink[] }
  | { error: unknown };

export type Endpoint = {
  apiEndpointUrl: string;
  customHeaders: CustomHeader[];
};

/**
 * Sends a JSON payload to an endpoint of a frontend, and returns the JSON of
 * its answer. An answer that is not a 200 is an error.
 */
export async function postToEndpoint(
  { apiEndpointUrl, customHeaders }: Endpoint,
  payload: string,
  describe: { endpointName: string; frontendName: string },
  signal?: AbortSignal,
): Promise<unknown> {
  const url = new URL(apiEndpointUrl);
  const { hostname } = url;

  const headers = new Headers({ 'Content-Type': 'application/json' });
  for (const { name, value } of customHeaders) {
    headers.set(name, value);
  }

  const isLoopback: boolean =
    hostname === 'localhost' || hostname === '127.0.0.1';

  const request = await fetch(url.toString(), {
    method: 'POST',
    headers,
    body: payload,
    signal,
    //@ts-expect-error targetAddressSpace is a Chromium thing
    // See https://github.com/WICG/local-network-access/blob/main/explainer.md
    targetAddressSpace: isLoopback ? 'loopback' : undefined, // e.g. localhost or 127.0.0.1
  });

  if (request.status !== 200) {
    throw new Error(
      `[Web Previews] ${describe.endpointName} for frontend "${describe.frontendName}" returned a ${request.status} status!`,
    );
  }

  return request.json();
}

export async function makeRequest(
  frontend: Frontend,
  payload: string,
): Promise<[string, FrontendStatus]> {
  try {
    if (!frontend.previewLinks) {
      throw new Error(`Missing "Preview Links API endpoint" option!`);
    }

    const response = await postToEndpoint(frontend.previewLinks, payload, {
      endpointName: 'API endpoint',
      frontendName: frontend.name,
    });

    if (!isValidResponse(response)) {
      throw new Error(
        `[Web Previews] API endpoint for frontend "${frontend.name}" returned an invalid payload!`,
      );
    }

    return [frontend.name, { previewLinks: response.previewLinks }];
  } catch (error) {
    return [frontend.name, { error }];
  }
}

export function useStatusByFrontend(
  ctx:
    | RenderItemFormSidebarCtx
    | RenderItemFormSidebarPanelCtx
    | RenderItemFormOutletCtx,
) {
  const [statusByFrontend, setStatusByFrontend] = useState<
    Record<string, FrontendStatus | undefined> | undefined
  >();
  const requestGenerationRef = useRef(0);

  const { frontends: rawFrontends } = normalizeParameters(
    ctx.plugin.attributes.parameters as Parameters,
  );

  const frontends = rawFrontends.filter((f) => !f.disabled && f.previewLinks);

  const {
    item,
    locale,
    itemType,
    environment: environmentId,
    currentUser,
    site: { id: siteId },
  } = ctx;

  const payloadBody = useDeepCompareMemo(
    () =>
      item
        ? JSON.stringify(
            {
              item,
              itemType,
              environmentId,
              locale,
              currentUser,
              siteId,
            },
            null,
            2,
          )
        : undefined,
    [environmentId, item, itemType, locale, currentUser],
  );

  const run = useDeepCompareCallback(
    async (frontends: Frontend[]) => {
      const requestGeneration = ++requestGenerationRef.current;

      if (!payloadBody) {
        if (requestGeneration === requestGenerationRef.current) {
          setStatusByFrontend(
            Object.fromEntries(
              frontends.map((frontend) => [
                frontend.name,
                { previewLinks: [] },
              ]),
            ),
          );
        }
        return;
      }

      const results = await Promise.all(
        frontends.map((frontend) => makeRequest(frontend, payloadBody)),
      );

      // A slower response for an older saved record must not overwrite the
      // links returned for a newer save.
      if (requestGeneration === requestGenerationRef.current) {
        setStatusByFrontend(Object.fromEntries(results));
      }
    },
    [payloadBody],
  );

  useDeepCompareEffect(() => {
    run(frontends);
  }, [run, frontends]);

  return [frontends, statusByFrontend] as const;
}
