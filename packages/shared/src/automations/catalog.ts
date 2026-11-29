/**
 * The trigger catalog: every event an automation can start on, as data.
 *
 * This file is the single place a trigger exists. The API validates a trigger's
 * config against it, the matcher reads its filter field, the dispatcher reads
 * its checkout rule, and the console builds the editor's trigger menu from it.
 * Adding an event — or a whole source, such as Slack — is rows here plus the
 * source's adapter in the API, with no migration and no new UI.
 *
 * Labels are the English copy the frames draw. The console translates them by
 * key (`automations.event.<type>`); the labels here are what the API's docs and
 * error details print.
 */

/**
 * Where a trigger comes from. `schedule` is ours; `webhook` is a routine's own
 * URL, which any outside system posts to and which fires that routine alone,
 * so it needs no hub; every other source is an external system that delivers
 * events through the inbound-events hub.
 */
export const TRIGGER_SOURCES = ['schedule', 'github', 'gmail', 'webhook', 'slack'] as const;
export type TriggerSource = (typeof TRIGGER_SOURCES)[number];

/**
 * The sources whose events arrive from outside: GitHub's through a webhook,
 * Gmail's from our own poll of the accounts a routine watches, Slack's from
 * the events a bot's own Slack app is sent.
 */
export const EXTERNAL_TRIGGER_SOURCES = [
  'github',
  'gmail',
  'slack',
] as const satisfies readonly TriggerSource[];
export type ExternalTriggerSource = (typeof EXTERNAL_TRIGGER_SOURCES)[number];

/**
 * What an external source's events happen to, and so what its triggers watch:
 * a repository for GitHub, a connected account for Gmail, one channel of a
 * bot's Slack app for Slack (`<slack account id>:<channel id>`).
 */
export const TRIGGER_SUBJECT_KINDS = {
  github: 'repository',
  gmail: 'gmail_connection',
  slack: 'slack_channel',
} as const satisfies Record<ExternalTriggerSource, string>;
export type TriggerSubjectKind = (typeof TRIGGER_SUBJECT_KINDS)[ExternalTriggerSource];

export function isExternalTriggerSource(value: unknown): value is ExternalTriggerSource {
  return (EXTERNAL_TRIGGER_SOURCES as readonly unknown[]).includes(value);
}

// ---------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------

/**
 * Every frequency a schedule can have. `cron` (2026-11-20) is a five-field
 * expression for what the others cannot say; bots write it from plain words,
 * and only a bot's routine holds one (the editor has no field for it).
 */
export const SCHEDULE_FREQUENCIES = [
  'once',
  'hourly',
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'cron',
] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** The six frequencies the automations editor offers, in the frames' order. */
export const EDITOR_SCHEDULE_FREQUENCIES = SCHEDULE_FREQUENCIES.filter(
  (frequency): frequency is Exclude<ScheduleFrequency, 'cron'> => frequency !== 'cron',
);

export interface ScheduleFrequencyDefinition {
  readonly frequency: ScheduleFrequency;
  readonly label: string;
  readonly description: string;
}

export const SCHEDULE_FREQUENCY_CATALOG: readonly ScheduleFrequencyDefinition[] = [
  { frequency: 'once', label: 'Once', description: 'On a chosen date and time' },
  { frequency: 'hourly', label: 'Hourly', description: 'Every hour, at a chosen minute' },
  { frequency: 'daily', label: 'Daily', description: 'Every day at a chosen time' },
  { frequency: 'weekdays', label: 'Weekdays', description: 'Monday to Friday at a chosen time' },
  { frequency: 'weekly', label: 'Weekly', description: 'On the days you pick' },
  { frequency: 'monthly', label: 'Monthly', description: 'On one day of the month' },
  { frequency: 'cron', label: 'Custom', description: 'On a cron expression' },
];

/**
 * The last day of the month a monthly schedule may name. 28, because every
 * month has one: "the 31st" would silently skip seven months a year.
 */
export const SCHEDULE_MAX_DAY_OF_MONTH = 28;

// ---------------------------------------------------------------------------
// External events
// ---------------------------------------------------------------------------

/**
 * The GitHub events a trigger can fire on: the frames' eleven, then
 * `check_passed` and `review` (2026-11-02), which a session watching its pull
 * request is woken by too. The ids are also the canonical `ExternalEvent.type`
 * the GitHub adapter normalizes a delivery to — one vocabulary from the webhook
 * to the editor.
 */
export const GITHUB_EVENT_TYPES = [
  'pr_opened',
  'pr_draft',
  'pr_sync',
  'pr_merged',
  'comment',
  'push',
  'issue_labeled',
  'check_failed',
  'issue_opened',
  'mention',
  'release',
  'check_passed',
  'review',
] as const;
export type GithubEventType = (typeof GITHUB_EVENT_TYPES)[number];

/** What a watched Gmail account delivers: a message arrived. */
export const GMAIL_EVENT_TYPES = ['mail_received'] as const;
export type GmailEventType = (typeof GMAIL_EVENT_TYPES)[number];

/**
 * What a watched Slack channel delivers: a new message someone wrote in it.
 * Not a mention or a DM, which reach the bot as a chat (`app_mention`,
 * `message.im`); not an edit, a deletion, a reaction or the app's own message.
 */
export const SLACK_EVENT_TYPES = ['channel_message'] as const;
export type SlackEventType = (typeof SLACK_EVENT_TYPES)[number];

/**
 * The subject a Slack message happened to: one channel of one bot's Slack app.
 * The app's account id comes first, so a channel two bots are in is two
 * subjects, each watched only by its own bot's routines.
 */
export function slackSubjectRef(accountId: string, channel: string): string {
  return `${accountId}:${channel}`;
}

/**
 * Whether a Slack trigger takes a message, past its author filter: a reply in
 * a thread only when the trigger asks for replies. A reply Slack also posts
 * to the channel (`thread_broadcast`) is still a reply.
 */
export function slackTriggerTakes(
  trigger: { threadReplies: boolean },
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  return trigger.threadReplies || attributes.threadReply !== true;
}

/** How many channels one Slack trigger may watch. */
export const SLACK_TRIGGER_CHANNELS_MAX = 20;

/** What a routine's webhook delivers: something posted to its URL. */
export const WEBHOOK_EVENT_TYPES = ['webhook_received'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/**
 * The most a webhook's body may weigh, in bytes. Larger is refused (`413`)
 * before anything is checked or stored.
 */
export const WEBHOOK_BODY_MAX_BYTES = 256 * 1024;

/**
 * How much of a webhook's body is kept with its run and reaches the bot, in
 * characters: the rest is cut, and the run says so.
 */
export const WEBHOOK_BODY_KEPT_CHARS = 16 * 1024;

/**
 * How far a signed webhook's timestamp may be from the server's clock, in
 * seconds, before it is refused as stale (a replay of an old request).
 */
export const WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

/** The header a signed webhook carries: `t=<unix seconds>,v1=<hex HMAC-SHA256>`. */
export const WEBHOOK_SIGNATURE_HEADER = 'x-oppenheimer-signature';

/** Every external event type any source defines. */
export type ExternalEventType = GithubEventType | GmailEventType | SlackEventType;

/**
 * The attribute a trigger's one filter value is compared with. `null` is an
 * event with nothing to narrow on (an issue opened, a release), whose trigger
 * always matches. A mail's `query` is the list of watched Gmail queries it
 * matched, so a trigger's query is found in it. A Slack message's `author`
 * is the Slack user id of whoever wrote it.
 */
export const TRIGGER_FILTER_FIELDS = ['baseBranch', 'branch', 'label', 'query', 'author'] as const;
export type TriggerFilterField = (typeof TRIGGER_FILTER_FIELDS)[number];

/**
 * How a filter compares. The frames offer one value or "any"; product/archive/github-experience.md's
 * `contains`, `one_of` and `regex` are operators to add here, not a change to
 * any stored shape.
 */
export const TRIGGER_FILTER_OPS = ['any', 'equals'] as const;
export type TriggerFilterOp = (typeof TRIGGER_FILTER_OPS)[number];

/**
 * Where a run's worktree starts, decided by what fired it. The prompt can
 * still send the agent elsewhere with git.
 */
export const RUN_CHECKOUT_RULES = [
  /** A fresh worktree on the repository's default branch. */
  'default_branch',
  'pull_request_head',
  'pushed_branch',
] as const;
export type RunCheckoutRule = (typeof RUN_CHECKOUT_RULES)[number];

export interface ExternalEventDefinition {
  readonly source: ExternalTriggerSource;
  readonly type: ExternalEventType;
  readonly label: string;
  readonly description: string;
  /** The attribute the trigger's filter narrows on, or `null` for none. */
  readonly filterField: TriggerFilterField | null;
  /** The filter a new trigger of this event starts with. */
  readonly defaultFilter: TriggerFilter;
  /**
   * The attribute an `any` filter still needs `true`: what "any" means for
   * this event. Mail is any mail that reached the inbox, while a query is
   * matched wherever the message landed.
   */
  readonly anyRequires?: string;
  readonly checkout: RunCheckoutRule;
  /**
   * Whether the event carries text written by people who may be outside the
   * workspace — an issue body, a comment, a fork's pull request. Such a trigger
   * caps the automation's permission at `auto` unless the owner confirms
   * `full`: untrusted text steering an agent with no guardrails on somebody's
   * own machine is the case that permission exists for.
   */
  readonly untrustedContent: boolean;
}

export type TriggerFilter = { op: 'any' } | { op: 'equals'; value: string };

export const ANY_FILTER: TriggerFilter = Object.freeze({ op: 'any' as const });

export const EXTERNAL_EVENT_CATALOG: readonly ExternalEventDefinition[] = [
  {
    source: 'github',
    type: 'pr_opened',
    label: 'Pull request opened',
    description: 'Opened, or a draft marked ready for review',
    filterField: 'baseBranch',
    defaultFilter: { op: 'equals', value: 'main' },
    checkout: 'pull_request_head',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'pr_draft',
    label: 'Draft opened',
    description: 'Opened as a draft, or converted to one',
    filterField: 'baseBranch',
    defaultFilter: { op: 'equals', value: 'main' },
    checkout: 'pull_request_head',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'pr_sync',
    label: 'Pull request pushed',
    description: 'New commits pushed to an open pull request',
    filterField: 'baseBranch',
    defaultFilter: { op: 'equals', value: 'main' },
    checkout: 'pull_request_head',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'pr_merged',
    label: 'Pull request merged',
    description: 'After the merge lands',
    filterField: 'baseBranch',
    defaultFilter: { op: 'equals', value: 'main' },
    checkout: 'pull_request_head',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'comment',
    label: 'Comment added',
    description: 'On a pull request or issue',
    filterField: null,
    defaultFilter: ANY_FILTER,
    checkout: 'default_branch',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'push',
    label: 'Push to branch',
    description: 'One run per push, not per commit',
    filterField: 'branch',
    defaultFilter: ANY_FILTER,
    checkout: 'pushed_branch',
    untrustedContent: false,
  },
  {
    source: 'github',
    type: 'issue_labeled',
    label: 'Label added',
    description: 'On a pull request or issue, once per label',
    filterField: 'label',
    defaultFilter: { op: 'equals', value: 'bug' },
    checkout: 'default_branch',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'check_failed',
    label: 'Check failed',
    description: 'Any Actions workflow or status check',
    filterField: 'branch',
    defaultFilter: ANY_FILTER,
    checkout: 'pull_request_head',
    untrustedContent: false,
  },
  {
    source: 'github',
    type: 'check_passed',
    label: 'Checks passed',
    description: 'An Actions workflow or check suite finished green',
    filterField: 'branch',
    defaultFilter: ANY_FILTER,
    checkout: 'pull_request_head',
    untrustedContent: false,
  },
  {
    source: 'github',
    type: 'review',
    label: 'Review submitted',
    description: 'An approval, changes requested or a review comment',
    filterField: null,
    defaultFilter: ANY_FILTER,
    checkout: 'pull_request_head',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'issue_opened',
    label: 'Issue opened',
    description: 'New issues only, not reopened ones',
    filterField: null,
    defaultFilter: ANY_FILTER,
    checkout: 'default_branch',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'mention',
    label: 'Mentioned @oppenheimer',
    description: 'In an issue, pull request or review',
    filterField: null,
    defaultFilter: ANY_FILTER,
    checkout: 'default_branch',
    untrustedContent: true,
  },
  {
    source: 'github',
    type: 'release',
    label: 'Release published',
    description: 'Pre-releases excluded',
    filterField: null,
    defaultFilter: ANY_FILTER,
    checkout: 'default_branch',
    untrustedContent: false,
  },
  {
    source: 'gmail',
    type: 'mail_received',
    label: 'Mail received',
    description: 'A message arrived in a connected Gmail account',
    filterField: 'query',
    defaultFilter: { op: 'any' },
    anyRequires: 'inbox',
    checkout: 'default_branch',
    untrustedContent: true,
  },
  {
    source: 'slack',
    type: 'channel_message',
    label: 'Slack message',
    description: 'A new message in a Slack channel its bot is in',
    filterField: 'author',
    defaultFilter: { op: 'any' },
    checkout: 'default_branch',
    untrustedContent: true,
  },
];

const BY_TYPE: ReadonlyMap<string, ExternalEventDefinition> = new Map(
  EXTERNAL_EVENT_CATALOG.map((definition) => [
    `${definition.source}:${definition.type}`,
    definition,
  ]),
);

export function externalEventDefinition(
  source: string,
  type: string,
): ExternalEventDefinition | undefined {
  return BY_TYPE.get(`${source}:${type}`);
}

/** The event types a source defines, in catalog order. */
export function externalEventTypesOf(source: ExternalTriggerSource): readonly ExternalEventType[] {
  return EXTERNAL_EVENT_CATALOG.filter((definition) => definition.source === source).map(
    (definition) => definition.type,
  );
}

/**
 * Whether an event's attributes satisfy a trigger's filter.
 *
 * Pure and shared, so the matcher in the API and the editor's "would have run N
 * times in the last 7 days" preview agree by construction. An event with no
 * filter field matches whatever the trigger stored; a missing attribute never
 * matches `equals`, because "no base branch" is not "main"; an `any` filter
 * matches unless the event says what it needs (`anyRequires`) is not so.
 */
export function matchesTriggerFilter(
  definition: Pick<ExternalEventDefinition, 'filterField' | 'anyRequires'>,
  filter: TriggerFilter,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  if (filter.op === 'any') return satisfiesAny(definition, attributes);
  if (definition.filterField === null) return true;
  const actual = attributes[definition.filterField];
  if (Array.isArray(actual)) return actual.includes(filter.value);
  return actual === filter.value;
}

/**
 * What `any` means for an event: every event, unless its definition names
 * an attribute `any` needs (`anyRequires`). The extension point for an
 * event whose "anything" is narrower than every delivery, as mail is the
 * mail that reached the inbox; the preview's SQL reads the same field.
 */
function satisfiesAny(
  definition: Pick<ExternalEventDefinition, 'anyRequires'>,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  return definition.anyRequires === undefined || attributes[definition.anyRequires] === true;
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

/**
 * What became of a firing before any session existed. Once a run is
 * `dispatched`, how it went is the session's turn to say, never this row's.
 */
export const AUTOMATION_RUN_OUTCOMES = ['pending', 'skipped', 'expired', 'dispatched'] as const;
export type AutomationRunOutcome = (typeof AUTOMATION_RUN_OUTCOMES)[number];

/** Why a firing did not become a session. Each is a guard's name for its refusal. */
export const AUTOMATION_SKIP_REASONS = [
  /** The automation is paused; only Run now passes. */
  'paused',
  /** The automation was deleted between the firing and the dispatch. */
  'deleted',
  /** An event our own App caused (a run's push, its comment). */
  'own_event',
  /**
   * A routine's event on the branch of a session its own bot started: the
   * session opened the pull request as the owner, so `own_event` cannot see it.
   */
  'own_session_event',
  /** The per-automation hourly cap. */
  'automation_rate_limited',
  /** The per-workspace hourly cap. */
  'workspace_rate_limited',
  /** Another run of the same automation is still live, and overlap is `skip`. */
  'overlapping',
  /** A schedule slot older than the missed-slot grace. */
  'missed',
  /** The owner can no longer start the session: host, project, membership. */
  'not_launchable',
  /** The host cannot run the agent (never probed, or no headless mode). */
  'agent_unavailable',
  /**
   * A bot's routine while its owner was away, from the spend guard, removed on
   * 2026-11-10. Nothing records it now; it stays for the runs that did.
   */
  'unattended',
  /**
   * A bot's heartbeat with nothing new in its chat since its last beat
   * (`product/design/bots/bot-routines.md` §6): no model turn is spent to say nothing.
   */
  'idle',
  /**
   * A Slack message whose channel the routine's bot can no longer read when
   * its run starts: its app revoked or uninstalled, a scope it lacks, or the
   * app no longer in the channel.
   */
  'slack_access',
] as const;
export type AutomationSkipReason = (typeof AUTOMATION_SKIP_REASONS)[number];

export const AUTOMATION_RUN_CAUSES = ['schedule', 'event', 'manual'] as const;
export type AutomationRunCause = (typeof AUTOMATION_RUN_CAUSES)[number];

/** Why an automation is paused. `user` is the one a person resumes without fixing anything. */
export const AUTOMATION_PAUSED_REASONS = [
  'user',
  'project_archived',
  'host_unpaired',
  'owner_lost_access',
  'bot_provider_missing',
  'cloud_key_missing',
  /** A routine's Slack app can no longer read a channel it watches: refused, disconnected, or taken out. */
  'slack_access_lost',
] as const;
export type AutomationPausedReason = (typeof AUTOMATION_PAUSED_REASONS)[number];

/**
 * Where a session runs, from New session, a task's Start session or an
 * automation's runs: a worktree on its `host`; Claude Code's cloud, which the
 * host's runner starts (`claude-cloud`); or a vendor's cloud the control plane
 * launches on the owner's key, with no host (`cursor`). A vendor's place is its
 * provider id in `CLOUD_AGENT_PROVIDERS`.
 */
export const AUTOMATION_PLACES = ['host', 'claude-cloud', 'cursor'] as const;
export type AutomationPlace = (typeof AUTOMATION_PLACES)[number];

/**
 * What each place asks of a host and of an agent, the one table every reader
 * of a place decides from:
 * - `host`: `runs` the session (it holds a place on the host while it lives),
 *   only `starts` it (a cloud session, gone from the host once it has
 *   started), or `null`, none at all (a vendor's);
 * - `agent`: the one agent the place runs, or `null` for any agent a host can.
 * A new place is a row here; nothing that reads a place names one.
 */
export const AUTOMATION_PLACE_RULES = Object.freeze({
  host: { host: 'runs', agent: null },
  'claude-cloud': { host: 'starts', agent: 'claude-code' },
  cursor: { host: null, agent: 'cursor' },
} as const satisfies Record<
  AutomationPlace,
  { host: 'runs' | 'starts' | null; agent: string | null }
>);

/** The places whose sessions a vendor runs with no host: each is a cloud provider's id. */
export type AutomationVendorPlace = {
  [P in AutomationPlace]: (typeof AUTOMATION_PLACE_RULES)[P]['host'] extends null ? P : never;
}[AutomationPlace];

export function isVendorPlace(place: AutomationPlace): place is AutomationVendorPlace {
  return AUTOMATION_PLACE_RULES[place].host === null;
}

const VENDOR_PLACES = AUTOMATION_PLACES.filter(isVendorPlace);

/** The host whose slots and disk a session in `place` takes: none once it only starts there. */
export function hostHeldBy(where: {
  place: AutomationPlace;
  hostId: string | null;
}): string | null {
  return AUTOMATION_PLACE_RULES[where.place].host === 'runs' ? where.hostId : null;
}

/**
 * Whether a place, an agent and a host agree, by the place's row: a host
 * exactly when the place has one, and the place's own agent, or, where it
 * takes any, one that is not a vendor's.
 */
export function automationPlaceFits(value: {
  place: AutomationPlace;
  agent: string;
  hostId: string | null | undefined;
}): boolean {
  const rule = AUTOMATION_PLACE_RULES[value.place];
  if (Boolean(value.hostId) !== (rule.host !== null)) return false;
  if (rule.agent !== null) return value.agent === rule.agent;
  // Any agent a host runs, never a vendor's own, which shares its place's id.
  return !VENDOR_PLACES.some((place) => place === value.agent);
}

/** The permission levels an unattended run may take. `ask` has nobody to ask. */
export const AUTOMATION_PERMISSIONS = ['auto', 'full'] as const;
export type AutomationPermission = (typeof AUTOMATION_PERMISSIONS)[number];

/** What a run does when the previous run of the same automation is still live. */
export const AUTOMATION_OVERLAP_POLICIES = ['skip', 'queue'] as const;
export type AutomationOverlapPolicy = (typeof AUTOMATION_OVERLAP_POLICIES)[number];

/**
 * What a run reads as, anywhere it is listed: one word derived on read from the
 * firing's outcome and, once dispatched, the session's turn. The console
 * draws three glyphs, `running`, `completed` and `failed`, and folds the rest
 * into them; the API still reports each one honestly.
 */
export const AUTOMATION_RUN_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
  'skipped',
  'expired',
] as const;
export type AutomationRunStatus = (typeof AUTOMATION_RUN_STATUSES)[number];

/**
 * How a bot routine's completed turn ended for the person, read from what the
 * turn kept: `replied` when it
 * left words in the chat, `quiet` when it left none (`nothing_to_report`, or
 * only tools). Null for any other run, and while it runs.
 */
export const ROUTINE_RUN_REPORTS = ['quiet', 'replied'] as const;
export type RoutineRunReport = (typeof ROUTINE_RUN_REPORTS)[number];

/**
 * What became of the Inbox notices a routine's turn sent (`notify`), apart
 * from how the turn ended: `sent` once one was stored for the Inbox, `failed`
 * when every one it tried was refused. Null when it sent none.
 */
export const ROUTINE_NOTICE_OUTCOMES = ['sent', 'failed'] as const;
export type RoutineNoticeOutcome = (typeof ROUTINE_NOTICE_OUTCOMES)[number];

/** The statuses the runs list shows unless asked otherwise: the ones that became sessions. */
export const LISTED_RUN_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const satisfies readonly AutomationRunStatus[];

/** The windows the runs list and the history chart offer, in the frames' words. */
export const RUN_WINDOWS = ['24h', '7d', '30d'] as const;
export type RunWindow = (typeof RUN_WINDOWS)[number];

export const RUN_WINDOW_DAYS: Readonly<Record<RunWindow, number>> = {
  '24h': 1,
  '7d': 7,
  '30d': 30,
};

/** How far back the history chart and the editor's GitHub preview look. */
export const RUN_HISTORY_DAYS = 30;
export const TRIGGER_PREVIEW_DAYS = 7;
