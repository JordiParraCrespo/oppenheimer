import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_PAUSED_REASONS,
  AUTOMATION_PERMISSIONS,
  AUTOMATION_PLACES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_STATUSES,
  GITHUB_EVENT_TYPES,
  GMAIL_EVENT_TYPES,
  SCHEDULE_FREQUENCIES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  SLACK_EVENT_TYPES,
  TRIGGER_SOURCES,
  WEBHOOK_EVENT_TYPES,
} from '@oppenheimer/shared/automations';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const automationRepositoryResponseSchema = z
  .object({
    installationId: uuidSchema.meta({
      description: 'The installation its tokens are minted through.',
    }),
    githubRepoId: z.string().meta({
      description: 'GitHub’s repository id, as a string (a bigint).',
      example: '821374923',
    }),
    fullName: z.string().meta({
      description: '`owner/repo`, as it was when the revision was saved.',
      example: 'acme/xrp-mobile',
    }),
  })
  .meta({ id: 'AutomationRepositoryResponseDto' });

export const automationRevisionResponseSchema = z
  .object({
    id: uuidSchema,
    number: z.number().meta({
      description: 'Numbered from 1; each save that changes what a run executes adds one.',
    }),
    place: z.enum(AUTOMATION_PLACES).meta({
      description:
        'Where each run’s session runs: on the host, in Claude Code’s cloud started from the host, or at a vendor with no host',
    }),
    hostId: uuidSchema
      .nullable()
      .meta({ description: 'The host a run starts on or from; null at a vendor' }),
    agent: z.string().meta({ example: 'claude-code' }),
    model: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The model a run uses; null for the agent’s default.' }),
    permission: z.enum(AUTOMATION_PERMISSIONS),
    effort: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The effort a run uses; null for the agent’s default.' }),
    prompt: z.string().meta({ description: 'The instructions every run is given.' }),
    repositories: z.array(automationRepositoryResponseSchema),
    createdAt: instantSchema,
  })
  .meta({ id: 'AutomationRevisionResponseDto' });

export const triggerFilterResponseSchema = z
  .object({
    op: z.enum(['any', 'equals']),
    value: z
      .string()
      .optional()
      .meta({ description: 'The branch or label, when `op` is `equals`.' }),
  })
  .meta({ id: 'TriggerFilterResponseDto' });

export const gmailTrackResponseSchema = z
  .object({
    keyAfter: z.string().meta({ description: 'The words right before an item’s id in a mail.' }),
    states: z
      .array(z.string())
      .meta({ description: 'The states an item can be in, most advanced first.' }),
    reconcileDays: z.number().meta({ description: 'How many days back a catch-up reads.' }),
  })
  .meta({ id: 'GmailTrackResponseDto' });

export const scheduleResponseSchema = z
  .object({
    frequency: z.enum(SCHEDULE_FREQUENCIES),
    hour: z.number().min(0).max(23),
    minute: z.number().min(0).max(59),
    days: z
      .array(z.number())
      .optional()
      .meta({ description: 'Weekly: 0 = Sunday … 6 = Saturday.' }),
    dayOfMonth: z.number().min(1).max(SCHEDULE_MAX_DAY_OF_MONTH).optional(),
    date: z.string().optional().meta({ description: 'Once: the local date, `YYYY-MM-DD`.' }),
    expression: z.string().optional().meta({
      description:
        'Cron: five fields (minute hour day-of-month month day-of-week) read in `timezone`, with `L`, `LW`, `d#n` and `dL`. A bot routine only.',
      example: '*/15 9-17 * * 1-5',
    }),
    timezone: z
      .string()
      .meta({ description: 'The IANA zone the wall time is in.', example: 'Europe/Madrid' }),
  })
  .meta({ id: 'ScheduleResponseDto' });

export const automationTriggerResponseSchema = z
  .object({
    id: uuidSchema,
    position: z.number().meta({ description: 'The card’s place in the editor, from 0.' }),
    source: z.enum(TRIGGER_SOURCES),
    // The enum is the contract: a trigger is written only through the catalog
    // (`externalEventDefinition`), so a stored event is always one of these.
    event: z.string().meta({
      description:
        '`schedule`, `webhook_received`, or the catalog event (`pr_opened`, `push`, `mail_received`, `channel_message`, …).',
      enum: [
        'schedule',
        ...GITHUB_EVENT_TYPES,
        ...GMAIL_EVENT_TYPES,
        ...WEBHOOK_EVENT_TYPES,
        ...SLACK_EVENT_TYPES,
      ],
    }),
    schedule: scheduleResponseSchema.optional(),
    repositories: z
      .array(z.string())
      .optional()
      .meta({ description: 'GitHub: the repositories it listens on.' }),
    filter: triggerFilterResponseSchema.optional(),
    connectionId: uuidSchema
      .optional()
      .meta({ description: 'Gmail: the connected account it watches.' }),
    query: z.string().nullable().optional().meta({
      description: 'Gmail: the query a new message must match; null for every new message.',
    }),
    track: gmailTrackResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Gmail: the items it follows by state; null wakes on each new mail.' }),
    channels: z
      .array(z.string())
      .optional()
      .meta({ description: 'Slack: the channel ids it watches, in its bot’s Slack app.' }),
    author: z.string().nullable().optional().meta({
      description:
        'Slack: the one person (a Slack user id) whose messages fire it; null for anyone’s.',
    }),
    threadReplies: z
      .boolean()
      .optional()
      .meta({ description: 'Slack: whether a reply in a thread fires it too.' }),
    nextFireAt: instantSchema.nullable().optional().meta({
      description:
        'Schedule: the next slot, UTC. Null for any other source, while the automation is paused, and when no slot is left.',
    }),
  })
  .meta({ id: 'AutomationTriggerResponseDto' });

export const automationRunSummaryResponseSchema = z
  .object({
    id: uuidSchema,
    title: z.string().meta({
      description: 'The name the agent gave the session, or the automation’s name and cause.',
    }),
    status: z.enum(AUTOMATION_RUN_STATUSES),
    sessionId: uuidSchema.nullable().meta({
      description: 'The session the run started — the run view — or null while queued or skipped.',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'AutomationRunSummaryResponseDto' });

export const automationResponseSchema = z
  .object({
    id: uuidSchema,
    organizationId: uuidSchema,
    projectId: uuidSchema,
    ownerUserId: uuidSchema.meta({
      description: 'Whose runs these are: every run acts as this person.',
    }),
    ownedByMe: z.boolean().meta({ description: 'Whether the caller owns it.' }),
    name: z.string().meta({ example: 'Review new pull requests' }),
    status: z
      .enum(AUTOMATION_STATUSES)
      .meta({ description: '`running` while any run is live, else `active` or `paused`.' }),
    pausedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it was paused; null while it is not.' }),
    pausedReason: z
      .enum(AUTOMATION_PAUSED_REASONS)
      .nullable()
      .optional()
      .meta({ description: 'Why it is paused; null while it is not.' }),
    nextRunAt: instantSchema.nullable().optional().meta({
      description:
        'The earliest next slot of its schedule triggers. Null when paused or event-only.',
    }),
    revision: automationRevisionResponseSchema,
    triggers: z.array(automationTriggerResponseSchema),
    overlap: z.enum(AUTOMATION_OVERLAP_POLICIES).nullable().optional().meta({
      description: 'What it does when a run is still going; null for the workspace’s setting.',
    }),
    maxRunsPerHour: z.number().nullable().optional().meta({
      description: 'The most runs it may start in an hour; null for the workspace’s setting.',
    }),
    version: z
      .number()
      .meta({ description: 'Send it back on a save; a stale one is refused (`AUTOMATIONS_003`).' }),
    runCount: z
      .number()
      .meta({ description: 'Runs that became sessions, over the listed window.' }),
    lastRuns: z
      .array(automationRunSummaryResponseSchema)
      .meta({ description: 'The last six, newest first.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'AutomationResponseDto' });
