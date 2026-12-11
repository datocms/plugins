export type FirstInstallationParameters = Record<string, never>;

export type CustomHeader = {
  name: string;
  value: string;
};

export type RawFrontend = {
  name: string;
  previewWebhook?: string;
  seoPreviewWebhook?: string;
  /** Sent to the Preview Links endpoint and to the SEO Previews endpoint */
  customHeaders?: CustomHeader[];
  disabled?: boolean;
  visualEditing?: {
    enableDraftModeUrl: string;
    initialPath?: string;
  };
};

export type RawVisualEditingSettings = {
  enableDraftModeUrl: string;
  initialPath?: string;
};

export type RawViewport = {
  name: string;
  width: string | number;
  height: string | number;
  icon: string;
};

export type Parameters = {
  frontends?: RawFrontend[];
  showVisualTab?: boolean;
  startOpen?: boolean;
  defaultSidebarWidth?: string;
  previewLinksSidebarDisabled?: boolean;
  previewLinksSidebarPanelDisabled?: boolean;
  previewLinksFormOutlet?: boolean;
  iframeAllowAttribute?: string;
  defaultViewports?: RawViewport[];
};

export type Viewport = {
  name: string;
  width: number;
  height: number;
  /** The kebab-case name of a Lucide icon, or of a legacy Font Awesome icon */
  icon: string;
};

export type Frontend = {
  name: string;
  disabled: boolean;
  previewLinks?: {
    apiEndpointUrl: string;
    customHeaders: CustomHeader[];
  };
  visualEditing?: {
    enableDraftModeUrl: string;
    initialPath?: string;
  };
  seoPreview?: {
    apiEndpointUrl: string;
    customHeaders: CustomHeader[];
  };
};

export type VisualEditingSettings = {
  enableDraftModeUrl: string;
  initialPath?: string;
};

export type NormalizedParameters = {
  frontends: Frontend[];
  showVisualTab: boolean;
  previewLinksSidebarPanel?: { startOpen: boolean };
  previewLinksFormOutlet: boolean;
  previewLinksSidebar?: { defaultWidth: number };
  iframeAllowAttribute: string | undefined;
  defaultViewports: Viewport[];
};

const DEFAULT_VIEWPORTS: readonly Viewport[] = [
  { name: 'Mobile', width: 375, height: 667, icon: 'smartphone' },
  { name: 'Tablet', width: 768, height: 1024, icon: 'tablet' },
  { name: 'Desktop', width: 1280, height: 800, icon: 'monitor' },
] as const;

export const DEFAULT_SIDEBAR_WIDTH = 900;

export const MIN_VIEWPORT_DIMENSION = 200;
export const MAX_VIEWPORT_DIMENSION = 3840;

export function normalizeParameters({
  frontends,
  showVisualTab,
  startOpen,
  defaultSidebarWidth,
  previewLinksSidebarDisabled,
  previewLinksSidebarPanelDisabled,
  previewLinksFormOutlet,
  iframeAllowAttribute,
  defaultViewports,
}: Parameters): NormalizedParameters {
  return {
    frontends:
      frontends?.map((frontend) => ({
        name: frontend.name,
        disabled: Boolean(frontend.disabled),
        previewLinks: frontend.previewWebhook
          ? {
              apiEndpointUrl: frontend.previewWebhook,
              customHeaders: frontend.customHeaders || [],
            }
          : undefined,
        seoPreview: frontend.seoPreviewWebhook
          ? {
              apiEndpointUrl: frontend.seoPreviewWebhook,
              customHeaders: frontend.customHeaders || [],
            }
          : undefined,
        visualEditing: frontend.visualEditing
          ? {
              enableDraftModeUrl: frontend.visualEditing.enableDraftModeUrl,
              initialPath: frontend.visualEditing.initialPath || undefined,
            }
          : undefined,
      })) || [],
    showVisualTab: typeof showVisualTab === 'boolean' ? showVisualTab : true,
    // If not explicitly disabled (backwards compatible), create the sidebar panel config
    previewLinksSidebarPanel: previewLinksSidebarPanelDisabled
      ? undefined
      : {
          startOpen: Boolean(startOpen),
        },
    // On unless explicitly turned off, also for installations predating it
    previewLinksFormOutlet:
      typeof previewLinksFormOutlet === 'boolean'
        ? previewLinksFormOutlet
        : true,
    // If not explicitly disabled (backwards compatible), create the sidebar config
    previewLinksSidebar: previewLinksSidebarDisabled
      ? undefined
      : {
          defaultWidth: defaultSidebarWidth
            ? Number.parseInt(defaultSidebarWidth, 10)
            : DEFAULT_SIDEBAR_WIDTH,
        },
    iframeAllowAttribute,
    defaultViewports: defaultViewports?.map((viewport) => ({
      name: viewport.name,
      width:
        typeof viewport.width === 'number'
          ? viewport.width
          : Number.parseInt(viewport.width, 10),
      height:
        typeof viewport.height === 'number'
          ? viewport.height
          : Number.parseInt(viewport.height, 10),
      icon: viewport.icon,
    })) || [...DEFAULT_VIEWPORTS],
  };
}

export function denormalizeParameters({
  frontends,
  showVisualTab,
  previewLinksSidebarPanel,
  previewLinksFormOutlet,
  previewLinksSidebar,
  iframeAllowAttribute,
  defaultViewports,
}: NormalizedParameters): Parameters {
  return {
    frontends: frontends.map((frontend) => {
      const rawFrontend: RawFrontend = {
        name: frontend.name,
      };

      if (frontend.disabled) {
        rawFrontend.disabled = true;
      }

      if (frontend.previewLinks) {
        rawFrontend.previewWebhook = frontend.previewLinks.apiEndpointUrl;
      }

      if (frontend.seoPreview) {
        rawFrontend.seoPreviewWebhook = frontend.seoPreview.apiEndpointUrl;
      }

      // Both endpoints get the same headers. The settings keep them only
      // while one of the endpoints is set
      const customHeaders =
        frontend.previewLinks?.customHeaders ??
        frontend.seoPreview?.customHeaders ??
        [];
      if (customHeaders.length > 0) {
        rawFrontend.customHeaders = customHeaders;
      }

      if (frontend.visualEditing) {
        rawFrontend.visualEditing = {
          enableDraftModeUrl: frontend.visualEditing.enableDraftModeUrl,
        };
        if (frontend.visualEditing.initialPath) {
          rawFrontend.visualEditing.initialPath =
            frontend.visualEditing.initialPath;
        }
      }

      return rawFrontend;
    }),
    showVisualTab,
    startOpen: previewLinksSidebarPanel?.startOpen,
    defaultSidebarWidth: previewLinksSidebar?.defaultWidth.toString(),
    previewLinksSidebarDisabled: !previewLinksSidebar,
    previewLinksSidebarPanelDisabled: !previewLinksSidebarPanel,
    previewLinksFormOutlet,
    iframeAllowAttribute,
    defaultViewports: defaultViewports.map((viewport) => ({
      name: viewport.name,
      width: viewport.width,
      height: viewport.height,
      icon: viewport.icon,
    })),
  };
}

export type PreviewLink = {
  url: string;
  label: string;
  reloadPreviewOnRecordUpdate: boolean | { delayInMs: number };
  /** The page updates itself on record changes, so it needs no manual reload */
  realtimeUpdates?: boolean;
};

export type Response = {
  previewLinks: PreviewLink[];
};

export function isValidPreviewLink(data: unknown): data is PreviewLink {
  return Boolean(
    typeof data === 'object' && data && 'label' in data && 'url' in data,
  );
}

export function isValidResponse(data: unknown): data is Response {
  if (typeof data !== 'object' || !data) {
    return false;
  }

  // TypeScript narrows `data` to `object` above. We check for the property
  // explicitly and then access it via the narrowed type.
  if (!('previewLinks' in data)) {
    return false;
  }

  // After `'previewLinks' in data`, TypeScript narrows to
  // `object & { previewLinks: unknown }`, allowing direct property access.
  const previewLinks = data.previewLinks;

  if (!Array.isArray(previewLinks)) {
    return false;
  }

  return previewLinks.every(isValidPreviewLink);
}

export function getVisualEditingFrontends(
  params: NormalizedParameters,
): Frontend[] {
  return params.frontends.filter(
    (f) => !f.disabled && f.visualEditing?.enableDraftModeUrl,
  );
}

export type PreviewLinkWithFrontend = PreviewLink & {
  frontendName: string;
};
