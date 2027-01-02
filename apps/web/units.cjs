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
  'analytics/screens/analytics': {
    reads: ['analytics-overview'],
  },
  'analytics/screens/analytics-bots': {
    reads: ['bots-overview', 'bots-automations', 'bots-breakdown', 'bots-no-bots', 'bots-waiting'],
  },
  'analytics/screens/analytics-limits': {
    reads: ['ai-limits'],
  },
  'analytics/screens/analytics-models': {
    reads: ['ai-models'],
  },
  'analytics/screens/analytics-sessions': {
    reads: ['sessions-overview', 'sessions-places'],
  },
  'analytics/screens/analytics-tabs': {
    reads: ['analytics-project-picker'],
  },
  'analytics/screens/analytics-tools': {
    reads: ['ai-tools'],
  },
  'analytics/screens/analytics/analytics-activity': {
    reads: ['analytics-activity-year'],
  },
  'analytics/tables/ai-tools-breakdown': {
    reads: ['ai-tools-breakdown-table'],
  },
  'analytics/tables/analytics-breakdown': {
    reads: ['analytics-breakdown-table'],
  },
  'analytics/tables/sessions-breakdown': {
    reads: ['sessions-breakdown-table'],
  },
  'artifacts/screens/artifact': {
    reads: ['artifact-page'],
  },
  // The gallery's filters live in the URL, which its route validates.
  'artifacts/screens/artifacts': {
    exposes: ['lib/artifacts-search'],
    reads: ['artifact-gallery'],
  },
  'artifacts/screens/shared-artifact': {
    reads: ['shared-artifact-page'],
  },
  'automations/automations-sidebar': {
    reads: ['automations-sidebar-list', 'automation-sidebar-row'],
  },
  'automations/dialogs/automation-editor-dialog': {
    reads: ['automation-editor', 'new-automation', 'edit-automation'],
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
    reads: ['runs-automation-facet', 'runs-project-facet'],
  },
  'bots/bot-chat-body': {
    reads: ['bot-engine', 'bot-question-card', 'bot-usage'],
  },
  // It holds one call's answer, so a new call mounts it, and its decision, afresh.
  'bots/bot-chat-body/bot-approval-card': {
    reads: ['pending-approval'],
  },
  'bots/bot-chat-body/bot-usage-card': {
    reads: ['bot-usage-summary'],
  },
  // The composer owns the draft its images go with: it adds, clears and sends them.
  'bots/bot-composer/bot-composer-image': {
    exposes: ['hooks/use-bot-images', 'lib/bot-images'],
  },
  'bots/bot-composer/bot-composer-top': {
    reads: ['bot-goal-notice', 'bot-loop-notice'],
  },
  // The composer hands its keys to the menu, so it holds the menu's state.
  'bots/bot-composer/bot-mention-menu': {
    exposes: ['hooks/use-mention-menu'],
  },
  // The composer hands its keys to the menu, so it holds the menu's state.
  'bots/bot-composer/bot-slash-menu': {
    exposes: ['hooks/use-slash-menu'],
  },
  'bots/bot-open-tab': {
    reads: ['bot-tab', 'listed-bot-tab', 'shown-bot-tab'],
  },
  'bots/bot-side-chat': {
    reads: ['bot-side-chat-body'],
  },
  'bots/bot-transcript': {
    reads: ['bot-message-images'],
  },
  // The routines page lays the same parts out on a card of its own.
  'bots/bot-routine-details': {
    reads: ['routine-gmail-watch'],
    exposes: ['bot-routine-webhook', 'routine-gmail-health', 'routine-recent-runs'],
  },
  // The turn's live line draws the call running now on the line it settles into.
  'bots/bot-transcript/bot-activity': {
    exposes: ['bot-trace-step-live'],
  },
  'bots/bots-sidebar': {
    reads: ['bots-sidebar-list', 'new-group'],
  },
  'bots/dialogs/add-bot-whatsapp-chats': {
    reads: ['bot-whatsapp-chat-candidates'],
  },
  'bots/screens/bot-chat/bot-chat-pane': {
    reads: ['bot-session-beside'],
  },
  // The chat's pane shows the feed in the panel's place, over the same wakes.
  'bots/screens/bot-chat/bot-chat-pane/bot-activity-panel': {
    exposes: ['bot-activity-feed'],
    reads: [
      'bot-activity-feed',
      'bot-panel-activity',
      'bot-panel-head',
      'bot-panel-files',
      'bot-panel-memory',
      'bot-panel-memory-count',
      'bot-panel-skills',
    ],
  },
  // Each choice in the panel saves itself, so one that fails says so beside itself.
  'bots/screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-permissions': {
    reads: [
      'bot-panel-grant',
      'bot-panel-level',
      'bot-panel-new-rule',
      'bot-panel-rule',
      'bot-panel-tool',
      'bot-panel-tool-group',
      'bot-panel-settings',
    ],
  },
  'bots/screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-tasks': {
    reads: ['bot-panel-task', 'bot-panel-task-list'],
  },
  'bots/screens/bot-chat/bot-chat-pane/bot-file-editor': {
    reads: [
      'bot-document-editor',
      'bot-file-picker',
      'bot-file-revisions',
      'bot-revision-paper',
      'bot-skill-editor',
    ],
  },
  'bots/screens/bot-gateways': {
    reads: ['bot-urgent-notices'],
  },
  'bots/screens/bot-gateways/bot-slack-panel': {
    reads: ['bot-slack', 'slack-owner-link', 'slack-setup'],
  },
  'bots/screens/bot-gateways/bot-telegram-panel': {
    reads: ['bot-telegram-gateways'],
  },
  'bots/screens/bot-gateways/bot-whatsapp-panel': {
    reads: ['bot-whatsapp-chat-row', 'bot-whatsapp-gateways', 'bot-whatsapp-number'],
  },
  'bots/screens/bot-instructions/bot-documents': {
    reads: ['bot-document-editor', 'bot-revisions'],
  },
  'bots/screens/bot-memory': {
    reads: ['bot-dreaming', 'bot-learning'],
  },
  'bots/screens/bot-permissions': {
    reads: ['bot-permission-rules', 'bot-tool-grants'],
  },
  'bots/screens/bot-profile/bot-profile-settings': {
    reads: ['bot-keepsakes', 'bot-shows-in'],
  },
  'bots/screens/bot-profile/bot-profile-settings/bot-profile-card': {
    reads: ['bot-group-select'],
  },
  'bots/screens/bot-settings': {
    reads: ['bot-settings-nav', 'bot-settings-top-bar', 'bot-settings-top-bar-skeleton'],
  },
  'bots/screens/model-providers-settings': {
    reads: ['connected-providers-count', 'utility-model'],
  },
  'bots/screens/model-providers-settings/model-providers': {
    reads: ['places-usage-line'],
  },
  'bots/screens/person-memory': {
    reads: ['kept-fact-row', 'person-about', 'person-facts'],
  },
  'bots/session-line': {
    reads: ['session-line-link'],
  },
  'bots/section-bots': {
    reads: ['section-bots-list', 'section-bots-menu'],
  },
  'bots/section-bots/section-bot-faces': {
    reads: ['section-bot-face'],
  },
  'calendar/calendar-sidebar': {
    reads: ['google-accounts-card', 'google-account-rows'],
  },
  'calendar/dialogs/event': {
    reads: ['event-editor', 'saved-event-editor'],
  },
  'calendar/screens/calendar': {
    reads: [
      'agenda-grid',
      'calendar-filters',
      'calendar-header',
      'calendar-mini-month',
      'calendar-surface',
      'month-grid',
    ],
  },
  'cloud-agents/screens/cloud-agents-settings': {
    reads: ['cloud-agent-providers'],
  },
  'hosts/dialogs/host-preferences-dialog': {
    reads: ['host-preferences'],
  },
  'hosts/screens/hosts-settings': {
    reads: ['host-list-rows', 'host-row'],
  },
  'inbox/inbox-list-body': {
    reads: ['inbox-list', 'inbox-row'],
  },
  'inbox/screens/inbox/inbox-reader': {
    reads: ['inbox-current'],
  },
  'inbox/screens/inbox/inbox-reader/inbox-item-message': {
    reads: [
      'inbox-bot-notice-card',
      'inbox-gmail-card',
      'inbox-notice-card',
      'inbox-pull-card',
      'inbox-run-card',
      'inbox-task-card',
      'inbox-whatsapp-card',
    ],
  },
  'inbox/screens/inbox/inbox-reader/inbox-item-message/inbox-report-card': {
    reads: ['inbox-report-images'],
  },
  'inbox/screens/inbox/inbox-reader/inbox-item-message/inbox-session-card': {
    reads: ['inbox-session-failure'],
  },
  'inbox/screens/inbox/inbox-reader/inbox-item-message/inbox-unattended-card': {
    reads: ['inbox-mute-session'],
  },
  // The route validates what Google put on the address.
  'mail/screens/gmail-return': {
    exposes: ['lib/gmail-return-search'],
  },
  'mail/screens/mail-settings/gmail-accounts': {
    reads: ['gmail-account-row'],
  },
  'mail/screens/mail-settings/scheduled-mail': {
    reads: ['scheduled-mail-row'],
  },
  // The route validates the page's search.
  'profile/screens/profile-settings': {
    exposes: ['lib/profile-search'],
    reads: ['account', 'time-tracking'],
  },
  'profile/screens/profile-settings/devices': {
    reads: ['device-rows'],
  },
  'profile/screens/profile-settings/profile-details': {
    reads: ['profile-details-rows', 'profile-name', 'profile-picture'],
  },
  'projects/dialogs/project': {
    reads: ['saved-project'],
  },
  'projects/dialogs/project/project-editor': {
    reads: ['project-defaults-summary', 'project-host-chips', 'project-repositories-field'],
  },
  'projects/screens/project': {
    reads: ['project-overview', 'project-stats'],
  },
  'projects/screens/projects': {
    reads: ['projects-list'],
  },
  'pull-requests/screens/pull-request-analytics': {
    reads: ['analytics-overview', 'analytics-project-not-read'],
  },
  'pull-requests/screens/pull-request-analytics/analytics-panels': {
    reads: ['analytics-sessions-followed'],
  },
  'pull-requests/screens/watched-repositories-settings': {
    reads: ['watched-repositories', 'watch-repository-search'],
  },
  'release/screens/about-settings': {
    reads: ['version-rows'],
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
    reads: ['session-agent-missing', 'session-share-button', 'session-start-line'],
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
  'tasks/dialogs/add-to-day': {
    reads: ['add-to-day-picker'],
  },
  'tasks/dialogs/start-session': {
    reads: ['start-session-draft', 'start-session-branch', 'start-session-folder-browser'],
  },
  'tasks/dialogs/task': {
    reads: ['task-editor', 'task-worked-by-row'],
  },
  'tasks/dialogs/task/task-sessions-row': {
    reads: ['link-session-picker'],
  },
  // Milestones' route validates its search schema.
  'tasks/plan-filters': {
    exposes: ['lib/plan-scope'],
  },
  'tasks/plan-sidebar': {
    reads: ['plan-nav'],
  },
  'tasks/screens/board': {
    reads: ['board-header'],
  },
  'tasks/screens/milestones': {
    reads: ['milestones-header'],
  },
  'tasks/screens/todo': {
    reads: ['todo-add', 'todo-header', 'todo-overdue-toggle'],
  },
  // The route validates its search schema.
  'tasks/screens/work-analytics': {
    exposes: ['lib/work-analytics'],
    reads: ['work-analytics-overview', 'work-breakdown'],
  },
  'tasks/screens/work-analytics/work-milestones': {
    reads: ['work-milestones-page'],
  },
  'telegram/screens/telegram-settings': {
    reads: ['telegram-accounts'],
  },
  'whatsapp/screens/whatsapp-settings': {
    reads: ['whatsapp-accounts', 'whatsapp-chats-link-row'],
  },
  // Its filters live in the URL, which the number's route validates.
  'whatsapp/tables/whatsapp-chats-table': {
    exposes: ['lib/chats-search'],
    reads: ['whatsapp-chat-row', 'whatsapp-chats-bulk'],
  },
};
