/**
 * What a folder unit of a module declares beyond its default, by its path
 * under `src/`. By default code outside a unit imports only its entry (the
 * file with the folder's name) and `<name>-skeleton`, and only the entry and
 * the hooks in the unit's `hooks/` read data or the router.
 *
 * - `exposes`: other files of the unit that code outside it may import, by
 *   their path in it (`hooks/use-runs-filters`).
 * - `reads`: private components that read data or the router themselves.
 *
 * `pnpm check:structure` fails an entry that names a unit or a file that is
 * not there.
 *
 * @type {Record<string, { exposes?: string[]; reads?: string[] }>}
 */
module.exports = {
  'automations/automations-sidebar': {
    reads: ['automations-sidebar-list', 'automation-sidebar-row'],
  },
  'automations/dialogs/automation-editor-dialog': {
    reads: ['automation-editor', 'new-automation', 'edit-automation', 'editor-where-step'],
  },
  'automations/dialogs/automation-editor-dialog/editor-trigger-step': {
    reads: ['github-trigger-card'],
  },
  'automations/screens/automation': {
    reads: ['automation-detail', 'automation-header'],
  },
  // Its filters live in the URL, which the runs page and an automation's page own.
  'automations/tables/runs-table': {
    exposes: ['lib/runs-search', 'hooks/use-runs-filters', 'hooks/use-run-period-label'],
    reads: ['runs-facets'],
  },
  'sessions/screens/agents-settings': {
    reads: ['claude-remote-control'],
  },
  'sessions/screens/new-session/new-session-form': {
    reads: ['new-session-agent', 'new-session-branch'],
  },
  'sessions/screens/new-session/new-session-form/new-session-folder': {
    reads: ['new-session-folder-browser'],
  },
  'sessions/screens/shared-session': {
    reads: ['shared-refusal', 'shared-session-pane', 'shared-session-terminal'],
  },
  'sessions/session-chat': {
    reads: ['session-chat-attaching-send'],
  },
  'sessions/session-pane': {
    reads: ['session-agent-missing', 'session-share-button'],
  },
  'sessions/session-pane/session-cloud-chat': {
    reads: ['session-cloud-chat-setup'],
  },
  'sessions/session-pane/session-cloud-summary': {
    reads: ['session-cloud-continue'],
  },
  'sessions/session-pane/session-provisioning': {
    reads: ['session-retry-start'],
  },
  'sessions/session-pane/session-side-pane': {
    reads: [
      'session-desktop',
      'side-agent-picker',
      'side-bot-picker',
      'side-session-picker',
      'side-terminal',
    ],
  },
  'sessions/session-pane/session-side-pane/session-browser': {
    reads: ['session-browser-frame', 'session-browser-ports'],
  },
  'sessions/session-tabs': {
    reads: ['session-open-tab', 'session-tab-session-menu', 'shown-session-tab'],
  },
  // The one terminal runtime, which the side pane's and a guest's terminal mount too.
  'sessions/session-terminal': {
    exposes: ['hooks/use-terminal'],
  },
  'sessions/sessions-sidebar': {
    reads: [
      'group-sessions-menu',
      'new-session-button',
      'pinned-group',
      'project-group',
      'sessions-sidebar-body',
    ],
  },
  'sessions/share-session': {
    reads: ['share-session-panel'],
  },
  'sessions/terminal-host-link': {
    reads: ['host-link-fix'],
  },
};
