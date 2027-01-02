import { z } from 'zod';
import { SESSION_EFFORTS } from '../agents/catalog.js';
import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_PERMISSIONS,
  AUTOMATION_PLACES,
  AUTOMATION_RUN_STATUSES,
  automationPlaceFits,
  GITHUB_EVENT_TYPES,
  GMAIL_EVENT_TYPES,
  RUN_HISTORY_DAYS,
  RUN_WINDOWS,
  type RunWindow,
  SCHEDULE_FREQUENCIES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  SLACK_EVENT_TYPES,
  SLACK_TRIGGER_CHANNELS_MAX,
  TRIGGER_SOURCES,
  WEBHOOK_EVENT_TYPES,
} from '../automations/catalog.js';
import { CRON_EXPRESSION_MAX, cronProblem } from '../automations/cron.js';
import { isValidTimeZone } from '../automations/schedule.js';
import { calendarDaysCovered, Duration } from '../time/index.js';
import { CLOUD_AGENT_IDS } from './cloud-agent.schema.js';
import { automationIdSchema, botIdSchema, hostIdSchema, projectIdSchema } from './ids.js';
import { paginationSchema } from './pagination.schema.js';
import {
  codingAgentSchema,
  displayNameSchema,
  githubRepoIdSchema,
  gitRefSchema,
  installationIdSchema,
  MODEL_ID_MAX,
  promptSchema,
} from './primitives.js';
import { calendarDateSchema, uuidSchema } from './scalars.js';
import { SLACK_CHANNEL_ID_PATTERN, SLACK_USER_ID_PATTERN } from './slack.schema.js';

/**
 * Automation shapes.
 *
 * What the editor's three steps send — Task, Trigger, Where it runs — and the
 * queries the overview, the runs list, the history chart and the trigger
 * preview make. The constraints decidable from the body alone are here; whether
 * the project holds the repositories, whether the host is the owner's and
 * whether the agent can run unattended are the API's to answer.
 */

/** How many triggers one automation may hold. The editor draws each as a card. */
export const MAX_AUTOMATION_TRIGGERS = 10;
/** How many of the project's repositories an automation may work in. */
export const MAX_AUTOMATION_REPOSITORIES = 20;
/** The highest hourly cap on its own runs that an automation takes. */
export const AUTOMATION_RUNS_PER_HOUR_MAX = 1_000;

/** The longest name of a time zone; the IANA database's own take half of it at most. */
export const TIME_ZONE_MAX = 64;

export const timeZoneSchema = z.string().min(1).max(TIME_ZONE_MAX).refine(isValidTimeZone);

const hourSchema = z.number().int().min(0).max(23);
const minuteSchema = z.number().int().min(0).max(59);
const weekdaySchema = z.number().int().min(0).max(6);

/**
 * A schedule card: the frequency and the fields that frequency reads. Fields a
 * frequency does not read are refused rather than ignored, so a stored rule
 * always says exactly what it does.
 */
export const scheduleTriggerInputSchema = z
  .object({
    source: z.literal('schedule'),
    frequency: z.enum(SCHEDULE_FREQUENCIES),
    hour: hourSchema,
    minute: minuteSchema,
    days: z.array(weekdaySchema).min(1).max(7).optional(),
    dayOfMonth: z.number().int().min(1).max(SCHEDULE_MAX_DAY_OF_MONTH).optional(),
    date: calendarDateSchema.optional(),
    /** `cron` only. `hour` and `minute` are still sent, and ignored, as `hourly` ignores `hour`. */
    expression: z.string().trim().min(1).max(CRON_EXPRESSION_MAX).optional(),
    timezone: timeZoneSchema,
  })
  .refine((value) => (value.frequency === 'weekly') === (value.days !== undefined), {
    path: ['days'],
  })
  .refine((value) => (value.frequency === 'monthly') === (value.dayOfMonth !== undefined), {
    path: ['dayOfMonth'],
  })
  .refine((value) => (value.frequency === 'once') === (value.date !== undefined), {
    path: ['date'],
  })
  .refine((value) => (value.frequency === 'cron') === (value.expression !== undefined), {
    path: ['expression'],
  })
  // Five readable fields, never two firings closer than `CRON_MIN_GAP_MINUTES`;
  // the hourly rate caps still bound the rest.
  .refine((value) => value.expression === undefined || cronProblem(value.expression) === null, {
    path: ['expression'],
  });

export type ScheduleTriggerInputDto = z.infer<typeof scheduleTriggerInputSchema>;

export const triggerFilterSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('any') }),
  z.object({ op: z.literal('equals'), value: gitRefSchema }),
]);

export type TriggerFilterDto = z.infer<typeof triggerFilterSchema>;

/**
 * A GitHub card: the event, the repositories it listens on (a subset of the
 * automation's), and one filter value or "any".
 */
export const githubTriggerInputSchema = z.object({
  source: z.literal('github'),
  event: z.enum(GITHUB_EVENT_TYPES),
  repositories: z.array(githubRepoIdSchema).min(1).max(MAX_AUTOMATION_REPOSITORIES),
  filter: triggerFilterSchema,
});

export type GithubTriggerInputDto = z.infer<typeof githubTriggerInputSchema>;

/** How long a watched Gmail query may be: Gmail's own search box is about this. */
export const GMAIL_TRIGGER_QUERY_MAX = 500;

/** How far back a tracked watch looks when it catches up: a first watch, a re-enable or a gap. */
export const GMAIL_TRACK_RECONCILE_DAYS_MAX = 14;
export const GMAIL_TRACK_PHRASE_MAX = 60;
export const GMAIL_TRACK_STATES_MAX = 8;

/**
 * A stateful mail watch (opt in): the trigger follows items (a parcel, an
 * order's shipment) by an id the mail names right after `keyAfter`, each in
 * the one of `states` its subject or snippet says first (not one it only
 * promises or denies: "will be delivered"), the list's order breaking a tie. It
 * wakes when an item's state changes, never for a mail that repeats a state
 * already told, and on a first watch, a re-enable or a history gap it reads
 * the last `reconcileDays` of matching mail once, as one catch-up of the
 * items' current states rather than one wake per old mail. Literal words, not
 * patterns: a mail's text is the sender's, and a pattern over it could hang
 * the poll.
 */
export const gmailTrackSchema = z.object({
  keyAfter: z.string().trim().min(1).max(GMAIL_TRACK_PHRASE_MAX),
  states: z
    .array(z.string().trim().min(1).max(GMAIL_TRACK_PHRASE_MAX))
    .min(1)
    .max(GMAIL_TRACK_STATES_MAX),
  reconcileDays: z.number().int().min(1).max(GMAIL_TRACK_RECONCILE_DAYS_MAX).default(3),
});

export type GmailTrackDto = z.infer<typeof gmailTrackSchema>;

/**
 * A Gmail card: one of the owner's connected accounts, and the Gmail query a
 * new message must match (`from:bank label:work`); without one, every new
 * message in the inbox fires it. With `track`, it follows items' states
 * instead of waking on each mail. Bot routines only.
 */
export const gmailTriggerInputSchema = z.object({
  source: z.literal('gmail'),
  event: z.enum(GMAIL_EVENT_TYPES),
  connectionId: uuidSchema,
  query: z.string().trim().max(GMAIL_TRIGGER_QUERY_MAX).nullable().default(null),
  track: gmailTrackSchema.nullable().default(null),
});

export type GmailTriggerInputDto = z.infer<typeof gmailTriggerInputSchema>;

/**
 * A webhook card: the routine runs when something is posted to its URL. The
 * URL and its signing secret are issued on the Routines tab, never in the
 * trigger, so whoever writes the trigger (the bot) never holds them. At most
 * one per routine; bot routines only.
 */
export const webhookTriggerInputSchema = z.object({
  source: z.literal('webhook'),
  event: z.enum(WEBHOOK_EVENT_TYPES).default('webhook_received'),
});

export type WebhookTriggerInputDto = z.infer<typeof webhookTriggerInputSchema>;

/**
 * A Slack card: new messages in some channels of the routine's bot's own
 * Slack app, the workspace that app is installed in. Optionally only one
 * person's (`author`, a Slack user id), and replies in a thread only when
 * `threadReplies` says so. Bot routines only; the API checks, on save and
 * again when a run starts, that the app is connected and in each channel.
 */
export const slackTriggerInputSchema = z.object({
  source: z.literal('slack'),
  event: z.enum(SLACK_EVENT_TYPES).default('channel_message'),
  channels: z
    .array(z.string().regex(SLACK_CHANNEL_ID_PATTERN))
    .min(1)
    .max(SLACK_TRIGGER_CHANNELS_MAX)
    .refine((items) => new Set(items).size === items.length),
  author: z.string().regex(SLACK_USER_ID_PATTERN).nullable().default(null),
  threadReplies: z.boolean().default(false),
});

export type SlackTriggerInputDto = z.infer<typeof slackTriggerInputSchema>;

/**
 * One trigger. A union on `source`, so a new source is a new member rather than
 * a new field on every trigger: the same shape the catalog and the
 * `automation_trigger.config` column take.
 */
export const triggerInputSchema = z.union([
  scheduleTriggerInputSchema,
  githubTriggerInputSchema,
  gmailTriggerInputSchema,
  webhookTriggerInputSchema,
  slackTriggerInputSchema,
]);

export type TriggerInputDto = z.infer<typeof triggerInputSchema>;

/**
 * How each run's agent is started: the model, the permission level and the effort.
 * Permission is `auto` or `full` only — `ask` has nobody to ask — and `auto`
 * is the default, because a default that escalates is the one mistake this
 * field must not make.
 */
export const automationLaunchSchema = z.object({
  model: z.string().min(1).max(MODEL_ID_MAX).optional(),
  permission: z.enum(AUTOMATION_PERMISSIONS).default('auto'),
  effort: z.enum(SESSION_EFFORTS).optional(),
});

export type AutomationLaunchDto = z.infer<typeof automationLaunchSchema>;

/**
 * One repository an automation works in. The editor offers the project's
 * repositories first and then every other repository the workspace's
 * installations reach, so a repository is named the way a session's checkout
 * is — our installation row plus GitHub's id — rather than by project.
 */
export const automationRepositoryInputSchema = z.object({
  installationId: installationIdSchema,
  githubRepoId: githubRepoIdSchema,
});

export type AutomationRepositoryInputDto = z.infer<typeof automationRepositoryInputSchema>;

const repositoriesSchema = z
  .array(automationRepositoryInputSchema)
  .min(1)
  .max(MAX_AUTOMATION_REPOSITORIES)
  .refine((items) => new Set(items.map((item) => item.githubRepoId)).size === items.length);

/**
 * An automation's fields, with no defaults: `PATCH` takes any of them, and an
 * absent one stays as it is. `POST` adds the defaults (`createAutomationSchema`).
 */
const automationFields = z.object({
  /** Where it runs: the project it is listed under, its repositories and host. */
  projectId: projectIdSchema,
  repositories: repositoriesSchema,
  /**
   * Where each run's session runs: on the host (the default), in Claude Code's
   * cloud started from the host, or at a vendor with no host
   * (`AUTOMATION_PLACES`).
   */
  place: z.enum(AUTOMATION_PLACES),
  /** The host a run starts on, or starts the cloud session from; null at a vendor. */
  hostId: hostIdSchema.nullable(),
  /** Task. */
  name: displayNameSchema,
  /** Trigger: any trigger starts a run. */
  triggers: z.array(triggerInputSchema).min(1).max(MAX_AUTOMATION_TRIGGERS),
  prompt: promptSchema,
  /**
   * Where it runs, continued: the agent and its model. Permission and effort are
   * not drawn by the frames; they default (`auto`, the agent's own effort) and
   * the API takes them for callers that set them.
   */
  agent: z.union([codingAgentSchema, z.enum(CLOUD_AGENT_IDS)]),
  launch: automationLaunchSchema,
  /** Absent is active: an automation starts listening as soon as it is saved. */
  active: z.boolean(),
  /** What a firing does while a run of this automation is still live. Null inherits the workspace's. */
  overlap: z.enum(AUTOMATION_OVERLAP_POLICIES).nullable().optional(),
  /** This automation's own hourly cap, under the workspace's. Null inherits. */
  maxRunsPerHour: z.number().int().min(1).max(AUTOMATION_RUNS_PER_HOUR_MAX).nullable().optional(),
});

/**
 * The editor's Task step: the two fields a person types. The rest of the
 * editor is picked, not typed, and the API checks it whole on save.
 */
export const automationTaskSchema = automationFields.pick({ name: true, prompt: true });

export type AutomationTaskDto = z.infer<typeof automationTaskSchema>;

/** Every GitHub trigger listens only on repositories the automation works in. */
function triggersWithinRepositories(value: {
  repositories?: AutomationRepositoryInputDto[];
  triggers?: TriggerInputDto[];
}): boolean {
  if (!value.repositories || !value.triggers) return true;
  const allowed = new Set(value.repositories.map((repository) => repository.githubRepoId));
  return value.triggers.every(
    (trigger) => trigger.source !== 'github' || trigger.repositories.every((id) => allowed.has(id)),
  );
}

/** `POST /automations`. */
export const createAutomationSchema = automationFields
  .extend({
    place: automationFields.shape.place.default('host'),
    launch: automationFields.shape.launch.default({ permission: 'auto' }),
    active: automationFields.shape.active.default(true),
  })
  .refine(triggersWithinRepositories, { path: ['triggers'] })
  /** The place, the agent and the host agree: a vendor runs its own agent with no host. */
  .refine(automationPlaceFits, { path: ['place'] });

export type CreateAutomationDto = z.infer<typeof createAutomationSchema>;

/**
 * `PATCH /automations/{id}` — Save. The editor sends what it edited; `version`
 * is the one it loaded, so a save over somebody else's (another tab's) is
 * refused rather than silently winning. `triggers`, when present, replaces the
 * set: the editor holds the whole list.
 */
export const updateAutomationSchema = automationFields
  .omit({ active: true })
  .partial()
  .extend({ version: z.number().int().min(1) })
  .refine(triggersWithinRepositories, { path: ['triggers'] });

export type UpdateAutomationDto = z.infer<typeof updateAutomationSchema>;

/**
 * The status pills over the automations and the bot routines: every live one,
 * the ones whose triggers fire, the paused ones.
 */
export const AUTOMATION_LIST_STATUSES = ['all', 'active', 'paused'] as const;
export type AutomationListStatus = (typeof AUTOMATION_LIST_STATUSES)[number];

/** The automations or routines a page lists unless it asks for another number. */
export const AUTOMATIONS_PAGE_SIZE = 25;

/** The most automations or routines one page lists. */
export const AUTOMATIONS_MAX_LIMIT = 100;

/** The longest search an automations list takes. */
export const AUTOMATIONS_QUERY_MAX = 200;

const automationsPageFields = paginationSchema.extend({
  status: z.enum(AUTOMATION_LIST_STATUSES).default('all'),
  /** Only the ones with a trigger of this source. */
  trigger: z.enum(TRIGGER_SOURCES).optional(),
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(AUTOMATIONS_QUERY_MAX))
    .optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(AUTOMATIONS_MAX_LIMIT)
    .default(AUTOMATIONS_PAGE_SIZE),
});

/**
 * `GET /automations`: one page of the workspace's session automations, oldest
 * first, narrowed to a project, a status, a trigger source and a search over
 * the automation's and its project's names, with the count each status pill
 * would show under the other filters.
 */
export const listAutomationsQuerySchema = automationsPageFields.extend({
  projectId: projectIdSchema.optional(),
});

export type ListAutomationsQueryDto = z.infer<typeof listAutomationsQuerySchema>;
export type ListAutomationsQueryInput = z.input<typeof listAutomationsQuerySchema>;

/** `GET /automations/routines`: the same page over every bot's routines, narrowed to a bot. */
export const listRoutinesQuerySchema = automationsPageFields.extend({
  botId: botIdSchema.optional(),
});

export type ListRoutinesQueryDto = z.infer<typeof listRoutinesQuerySchema>;
export type ListRoutinesQueryInput = z.input<typeof listRoutinesQuerySchema>;

/**
 * The orders a bot's routines are listed in: `created`, oldest first (its
 * Routines tab and its chat's panel), or `next`, only the ones with a run coming or paused, the
 * soonest run first and the paused ones last (for a
 * client that shows only what is coming; no screen of ours asks for it).
 */
export const BOT_ROUTINE_ORDERS = ['created', 'next'] as const;
export type BotRoutineOrder = (typeof BOT_ROUTINE_ORDERS)[number];

/** `GET /bots/{id}/routines`: one page of a bot's routines. */
export const listBotRoutinesQuerySchema = paginationSchema.extend({
  order: z.enum(BOT_ROUTINE_ORDERS).default('created'),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(AUTOMATIONS_MAX_LIMIT)
    .default(AUTOMATIONS_PAGE_SIZE),
});

export type ListBotRoutinesQueryDto = z.infer<typeof listBotRoutinesQuerySchema>;

/** The longest period of days the runs list takes: what the history chart reads. */
export const RUN_RANGE_MAX_DAYS = 90;

/** The window the runs list reads when a reader names none. */
export const RUN_WINDOW_DEFAULT = '30d' satisfies RunWindow;

/** The most runs one page of the Runs tab holds. */
export const RUNS_LIMIT_MAX = 100;

/** The runs on a page when a reader names no number. */
export const RUNS_PAGE_SIZE = 10;

/**
 * A calendar day, `YYYY-MM-DD`, that exists, from 1970 to 9998: the day after
 * the last must still be a four-digit year, and `Date.UTC` reads years below
 * 100 as the 1900s.
 */
const runDaySchema = z
  .string()
  .regex(/^(19[7-9]\d|[2-9]\d{3})-\d{2}-\d{2}$/)
  .refine((value) => value <= '9998-12-31')
  .refine((value) => {
    const at = Date.parse(`${value}T00:00:00Z`);
    return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
  });

/**
 * The rule for picked days, wherever a query takes them: both ends or
 * neither, in order, and at most `RUN_RANGE_MAX_DAYS`.
 */
function checkPickedDays(query: { from?: string; to?: string }, ctx: z.RefinementCtx): void {
  if ((query.from === undefined) !== (query.to === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'from and to go together' });
    return;
  }
  if (!query.from || !query.to) return;
  if (query.from > query.to) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'to is before from' });
  } else if (calendarDaysCovered(query.from, query.to) > RUN_RANGE_MAX_DAYS) {
    ctx.addIssue({
      code: 'custom',
      path: ['from'],
      message: `at most ${RUN_RANGE_MAX_DAYS} days`,
    });
  }
}

const statusListSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
  z.array(z.enum(AUTOMATION_RUN_STATUSES)).min(1),
);

/**
 * `GET /automation-runs` — the Runs tab, and one automation's runs. Pages of
 * ten with a total, because the foot reads "1–10 of 65" with Previous and Next;
 * the page is bounded as every offset list's is.
 */
export const listAutomationRunsQuerySchema = z
  .object({
    automationId: automationIdSchema.optional(),
    projectId: projectIdSchema.optional(),
    status: statusListSchema.optional(),
    window: z.enum(RUN_WINDOWS).default(RUN_WINDOW_DEFAULT),
    /**
     * Calendar days in `timeZone`, both included: the console's period picker.
     * Given together, they win over `window`.
     */
    from: runDaySchema.optional(),
    to: runDaySchema.optional(),
    /** The zone `from` and `to` are days in; UTC when absent. */
    timeZone: timeZoneSchema.optional(),
    page: paginationSchema.shape.page,
    limit: z.coerce.number<number>().int().min(1).max(RUNS_LIMIT_MAX).default(RUNS_PAGE_SIZE),
  })
  .superRefine(checkPickedDays);

export type ListAutomationRunsQueryDto = z.infer<typeof listAutomationRunsQuerySchema>;

/**
 * `GET /automation-runs/history` — the run-history chart: one bar per local
 * day, so the day boundaries are the viewer's, which is why the zone travels.
 */
export const runHistoryQuerySchema = z
  .object({
    automationId: automationIdSchema.optional(),
    projectId: projectIdSchema.optional(),
    days: z.coerce.number<number>().int().min(1).max(RUN_RANGE_MAX_DAYS).default(RUN_HISTORY_DAYS),
    /**
     * Calendar days in `timezone`, both included: the period the runs list
     * picked. Given together, they win over `days`.
     */
    from: runDaySchema.optional(),
    to: runDaySchema.optional(),
    timezone: timeZoneSchema.default('UTC'),
  })
  .superRefine(checkPickedDays);

export type RunHistoryQueryDto = z.infer<typeof runHistoryQuerySchema>;

/**
 * `POST /automations/trigger-preview` — "Listening on xrp-mobile · would have
 * run 4 times in the last 7 days": a GitHub card replayed against what the
 * webhook actually received, before it is saved.
 */
export const triggerPreviewSchema = githubTriggerInputSchema.extend({
  days: z.number().int().min(1).max(30).default(7),
});

export type TriggerPreviewDto = z.infer<typeof triggerPreviewSchema>;

/**
 * `PATCH /automation-settings` — the workspace's level of the limits. Each
 * field optional; `null` clears it back to the platform default. The platform
 * ceilings still apply over whatever is set here.
 */
export const updateAutomationSettingsSchema = z.object({
  maxRunsPerAutomationHour: z.number().int().min(1).max(10_000).nullable().optional(),
  maxRunsPerWorkspaceHour: z.number().int().min(1).max(100_000).nullable().optional(),
  liveRunsPerHost: z.number().int().min(1).max(100).nullable().optional(),
  overlap: z.enum(AUTOMATION_OVERLAP_POLICIES).nullable().optional(),
  staleTtlSeconds: z.number().int().min(60).max(Duration.days(7).toSeconds()).nullable().optional(),
  missedGraceSeconds: z
    .number()
    .int()
    .min(0)
    .max(Duration.days(1).toSeconds())
    .nullable()
    .optional(),
  maxRunSeconds: z.number().int().min(60).max(Duration.days(7).toSeconds()).nullable().optional(),
});

export type UpdateAutomationSettingsDto = z.infer<typeof updateAutomationSettingsSchema>;
