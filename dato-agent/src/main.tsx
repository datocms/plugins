import { connect } from 'datocms-plugin-sdk';
import Canvas from 'datocms-react-ui/Canvas';
import 'datocms-react-ui/styles.css';
import { lazy, Suspense } from 'react';
import AgentUnavailableFrame from './entrypoints/AgentUnavailableFrame';
import InspectorEmptyPanel from './entrypoints/InspectorEmptyPanel';
import LoadingFrame from './entrypoints/LoadingFrame';
import OAuthCallbackPage from './entrypoints/OAuthCallbackPage';
import { APPROVAL_DETAILS_MODAL_ID } from './lib/approvalDetailsModal';
import { normalizeConfig } from './lib/config';
import { FILE_DETAILS_MODAL_ID } from './lib/fileDetailsModal';
import {
  inspectorRecordPaneWidth,
  readAgentPaneWidth,
} from './lib/inspectorLayout';
import { handleOAuthCallbackIfPresent } from './lib/oauth';
import { canRoleUseDatoAgent } from './lib/permissions';
import { DEFAULT_SIDEBAR_WIDTH, readSidebarWidth } from './lib/persistedWidth';
import { TEXTS } from './texts';
import { render } from './utils/render';

const ApprovalDetailsModal = lazy(
  () => import('./entrypoints/ApprovalDetailsModal'),
);
const ConfigScreen = lazy(() => import('./entrypoints/ConfigScreen'));
const FileDetailsModal = lazy(() => import('./entrypoints/FileDetailsModal'));
const AgentInspector = lazy(() => import('./entrypoints/AgentInspector'));
const AgentSidebar = lazy(() => import('./entrypoints/AgentSidebar'));

function renderOAuthCallbackPage(message: string, error = false): void {
  render(<OAuthCallbackPage error={error} message={message} />);
}

let handledOAuthCallback = false;

try {
  handledOAuthCallback = handleOAuthCallbackIfPresent();
  if (handledOAuthCallback) {
    renderOAuthCallbackPage(
      'This window closes by itself when your connection is ready.',
    );
  }
} catch {
  handledOAuthCallback = true;
  // The title says that it failed. The error is written for developers.
  renderOAuthCallbackPage('Close this window and connect again.', true);
}

if (!handledOAuthCallback) {
  connect({
    mainNavigationTabs(ctx) {
      const config = normalizeConfig(ctx.plugin.attributes.parameters);
      if (!canRoleUseDatoAgent(config, ctx.currentRole?.id)) {
        return [];
      }

      return [
        {
          label: 'Agent (Beta)',
          icon: 'bot-message-square',
          placement: ['before', 'content'],
          pointsTo: {
            inspectorId: 'dato-agent',
            // Inspector tabs render the CMS record in the right-hand secondary
            // pane, so this value deliberately reserves most of the viewport
            // for the record and leaves the agent as a compact companion.
            preferredWidth: inspectorRecordPaneWidth(
              window.outerWidth,
              readAgentPaneWidth(),
            ),
            initialInspectorPanel: {
              panelId: 'dato-agent-empty',
            },
          },
        },
      ];
    },

    renderConfigScreen(ctx) {
      render(
        <Suspense fallback={<LoadingFrame ctx={ctx} />}>
          <ConfigScreen ctx={ctx} />
        </Suspense>,
      );
    },

    itemFormSidebars(_itemType, ctx) {
      const config = normalizeConfig(ctx.plugin.attributes.parameters);
      if (
        !config.enableRecordSidebar ||
        !canRoleUseDatoAgent(config, ctx.currentRole?.id)
      ) {
        return [];
      }

      return [
        {
          id: 'dato-agent',
          label: 'Dato Agent (Beta)',
          preferredWidth:
            readSidebarWidth(ctx.site.id) ?? DEFAULT_SIDEBAR_WIDTH,
        },
      ];
    },

    renderItemFormSidebar(sidebarId, ctx) {
      if (sidebarId !== 'dato-agent') {
        return;
      }

      const config = normalizeConfig(ctx.plugin.attributes.parameters);
      if (!canRoleUseDatoAgent(config, ctx.currentRole?.id)) {
        render(<AgentUnavailableFrame ctx={ctx} />);
        return;
      }

      render(
        <Suspense fallback={<LoadingFrame ctx={ctx} />}>
          <AgentSidebar ctx={ctx} />
        </Suspense>,
      );
    },

    renderInspector(inspectorId, ctx) {
      if (inspectorId !== 'dato-agent') {
        return;
      }

      const config = normalizeConfig(ctx.plugin.attributes.parameters);
      if (!canRoleUseDatoAgent(config, ctx.currentRole?.id)) {
        render(<AgentUnavailableFrame ctx={ctx} />);
        return;
      }

      render(
        <Suspense fallback={<LoadingFrame ctx={ctx} />}>
          <AgentInspector ctx={ctx} />
        </Suspense>,
      );
    },

    renderInspectorPanel(panelId, ctx) {
      if (panelId === 'dato-agent-empty') {
        const config = normalizeConfig(ctx.plugin.attributes.parameters);
        // For a role that may not use the agent, the chat pane next to it
        // already says so: this pane stays empty
        render(
          canRoleUseDatoAgent(config, ctx.currentRole?.id) ? (
            <InspectorEmptyPanel ctx={ctx} />
          ) : (
            <Canvas ctx={ctx} noAutoResizer texts={TEXTS}>
              {null}
            </Canvas>
          ),
        );
      }
    },

    renderModal(modalId, ctx) {
      switch (modalId) {
        case APPROVAL_DETAILS_MODAL_ID:
          render(
            <Suspense fallback={<LoadingFrame ctx={ctx} />}>
              <ApprovalDetailsModal ctx={ctx} />
            </Suspense>,
          );
          break;
        case FILE_DETAILS_MODAL_ID:
          render(
            <Suspense fallback={<LoadingFrame ctx={ctx} />}>
              <FileDetailsModal ctx={ctx} />
            </Suspense>,
          );
          break;
      }
    },
  });
}
