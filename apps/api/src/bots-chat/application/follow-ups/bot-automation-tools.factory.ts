import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { HostId } from '@oppenheimer/shared';
import {
  AUTOMATION_RUN_STATUSES,
  cronToEnglish,
  RUN_HISTORY_DAYS,
  RUN_WINDOWS,
} from '@oppenheimer/shared/automations';
import { z } from 'zod';
import type { AutomationEntity } from '../../../automations/domain/automation.entity';
import type {
  AutomationTriggerProps,
  ScheduleTriggerConfig,
} from '../../../automations/domain/automation.types';
import type {
  AutomationDetail,
  AutomationPage,
  AutomationRunDigest,
  RunPage,
  RunReadModel,
} from '../../../automations/domain/automation-read.types';
import { FindAutomationQuery } from '../../../automations/queries/find-automation/find-automation.query';
import { FindAutomationRunsQuery } from '../../../automations/queries/find-automation-runs/find-automation-runs.query';
import { FindAutomationsQuery } from '../../../automations/queries/find-automations/find-automations.query';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { cut, formatToolList, formatToolTime } from '../../domain/tools/bot-tool-text.policy';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';

/** The most automations one `list_automations` call returns. */
const AUTOMATIONS_LIMIT_MAX = 50;
const AUTOMATIONS_LIMIT_DEFAULT = 25;
/** The most runs one `run_history` call returns. */
const RUNS_LIMIT_MAX = 25;
const RUNS_LIMIT_DEFAULT = 10;
const RUN_WINDOW_DEFAULT = '7d' satisfies (typeof RUN_WINDOWS)[number];
/** The longest window run_history reads back. */
const RUN_WINDOW_LONGEST = RUN_WINDOWS[RUN_WINDOWS.length - 1];
const PROMPT_MAX = 1_500;

const TEST_RESULTS_NOTE = promptText('routines/tools-automation.test-results-note');

/**
 * Automations, the reads: the workspace's automations,
 * one with its triggers and settings, and their past runs. Making, changing,
 * running and pausing one ask the owner first.
 */
@Injectable()
export class BotAutomationToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'automations' as const;

  constructor(private readonly queryBus: QueryBus) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.listAutomations(), this.getAutomation(), this.runHistory()];
  }

  private listAutomations(): BotToolDefinition {
    return defineBotTool({
      name: 'list_automations',
      readOnly: true,
      scope: 'automations:read',
      description: promptText('routines/tools-automation.list-automations', {
        automationsLimitMax: String(AUTOMATIONS_LIMIT_MAX),
      }),
      input: z.object({
        project_id: z
          .uuid()
          .brand<'ProjectId'>()
          .optional()
          .describe(promptText('routines/tools-automation.list-automations-project-id')),
        limit: z
          .number()
          .int()
          .min(1)
          .max(AUTOMATIONS_LIMIT_MAX)
          .default(AUTOMATIONS_LIMIT_DEFAULT)
          .describe(
            promptText('routines/tools-automation.list-automations-limit', {
              automationsLimitMax: String(AUTOMATIONS_LIMIT_MAX),
              automationsLimitDefault: String(AUTOMATIONS_LIMIT_DEFAULT),
            }),
          ),
      }),
      run: async (input, context) => {
        const listing = await this.queryBus.execute<FindAutomationsQuery, AutomationPage>(
          new FindAutomationsQuery({
            scope: context.owner,
            filter: { projectId: input.project_id, status: 'all' },
            page: 1,
            limit: input.limit,
          }),
        );
        const shown = listing.automations;
        return formatToolList(
          'Automations',
          shown.map((automation) =>
            describeAutomation(automation, listing.digests.get(automation.id), context),
          ),
          input.project_id
            ? promptText('routines/tools-automation.list-none-in-project')
            : promptText('routines/tools-automation.list-none-in-workspace'),
          {
            shown: shown.length,
            total: listing.total,
            hint: promptText('routines/tools-automation.list-automations-hint'),
          },
        );
      },
    });
  }

  private getAutomation(): BotToolDefinition {
    return defineBotTool({
      name: 'get_automation',
      readOnly: true,
      scope: 'automations:read',
      description: promptText('routines/tools-automation.get-automation', {
        runHistoryDays: String(RUN_HISTORY_DAYS),
        promptMax: String(PROMPT_MAX),
      }),
      input: z.object({
        automation_id: z
          .uuid()
          .brand<'AutomationId'>()
          .describe(promptText('routines/tools-automation.get-automation-automation-id')),
      }),
      run: async (input, context) => {
        const { automation, digest } = await this.queryBus.execute<
          FindAutomationQuery,
          AutomationDetail
        >(new FindAutomationQuery({ scope: context.owner, automationId: input.automation_id }));
        const { target } = automation;
        // The query answers a session automation or not found; a routine is read with update_routine.
        if (target.kind !== 'session') {
          throw new BotToolRefusal(
            promptText('routines/tools-automation.get-automation-not-found', {
              id: input.automation_id,
            }),
          );
        }
        const { revision } = target;
        const lines = [
          `Automation ${automation.id} "${automation.name}"`,
          `- state: ${describeState(automation)}`,
          `- project: ${target.projectId}`,
          `- runs ${describePlace(revision)}; agent ${revision.agent}${revision.model ? `, model ${revision.model}` : ''}; permission ${revision.permission}${revision.effort ? `; effort ${revision.effort}` : ''}`,
          `- repositories: ${revision.repositories.length ? revision.repositories.map((repository) => repository.fullName).join(', ') : promptText('routines/tools-automation.get-automation-none-runs-checkout')}`,
          `- revision: ${revision.number}, saved ${formatToolTime(revision.createdAt, context.timeZone)}`,
          promptText('routines/tools-automation.get-automation-when-another-run', {
            overlap: automation.overlap ?? 'the workspace default',
          }),
          `- hourly cap: ${automation.maxRunsPerHour === null ? "the workspace's" : `${automation.maxRunsPerHour} runs`}`,
          'Triggers:',
          ...(automation.triggers.length
            ? automation.triggers.map((trigger) => `  - ${describeTrigger(trigger, context)}`)
            : [`  ${promptText('routines/tools-automation.get-automation-none-runs-only')}`]),
          `Prompt:\n${cut(revision.prompt, PROMPT_MAX)}`,
          describeDigest(digest, context),
        ];
        return lines.join('\n');
      },
    });
  }

  private runHistory(): BotToolDefinition {
    return defineBotTool({
      name: 'run_history',
      readOnly: true,
      scope: 'automations:read',
      description: promptText('routines/tools-automation.run-history', {
        runsLimitMax: String(RUNS_LIMIT_MAX),
        runWindowLongest: RUN_WINDOW_LONGEST,
      }),
      input: z.object({
        automation_id: z
          .uuid()
          .brand<'AutomationId'>()
          .optional()
          .describe(promptText('routines/tools-automation.run-history-automation-id')),
        project_id: z
          .uuid()
          .brand<'ProjectId'>()
          .optional()
          .describe(promptText('routines/tools-automation.run-history-project-id')),
        status: z
          .array(z.enum(AUTOMATION_RUN_STATUSES))
          .min(1)
          .optional()
          .describe(promptText('routines/tools-automation.run-history-status')),
        window: z
          .enum(RUN_WINDOWS)
          .default(RUN_WINDOW_DEFAULT)
          .describe(
            promptText('routines/tools-automation.run-history-window', {
              runWindows: RUN_WINDOWS.join(', '),
              runWindowDefault: RUN_WINDOW_DEFAULT,
            }),
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(RUNS_LIMIT_MAX)
          .default(RUNS_LIMIT_DEFAULT)
          .describe(
            promptText('routines/tools-automation.run-history-limit', {
              runsLimitMax: String(RUNS_LIMIT_MAX),
              runsLimitDefault: String(RUNS_LIMIT_DEFAULT),
            }),
          ),
      }),
      run: async (input, context) => {
        const page = await this.queryBus.execute<FindAutomationRunsQuery, RunPage>(
          new FindAutomationRunsQuery({
            scope: context.owner,
            filters: {
              automationId: input.automation_id,
              projectId: input.project_id,
              status: input.status,
              window: input.window,
              page: 1,
              limit: input.limit,
            },
          }),
        );
        const listing = formatToolList(
          `Runs, last ${input.window}`,
          page.items.map((run) => describeRun(run, context)),
          promptText('routines/tools-automation.run-history-runs-last-match', {
            window: input.window,
          }),
          {
            shown: page.items.length,
            total: page.total,
            hint: promptText('routines/tools-automation.run-history-hint'),
          },
        );
        if (page.items.length === 0) return listing;
        const { counts } = page;
        return [
          listing,
          promptText('routines/tools-automation.run-history-window-completed-failed', {
            completed: String(counts.completed),
            failed: String(counts.failed),
            running: String(counts.running),
            all: String(counts.all),
          }),
          TEST_RESULTS_NOTE,
        ].join('\n');
      },
    });
  }
}

function describeAutomation(
  automation: AutomationEntity,
  digest: AutomationRunDigest | undefined,
  context: BotToolCallContext,
): string {
  const triggers = automation.triggers.length
    ? automation.triggers.map((trigger) => describeTrigger(trigger, context)).join(', ')
    : 'by hand only';
  const lastRun = digest?.lastRuns[0];
  const parts = [
    describeState(automation),
    automation.target.kind === 'session' ? `project ${automation.target.projectId}` : 'a routine',
    `triggers: ${triggers}`,
    digest?.running ? 'a run is live now' : 'nothing running',
    `${digest?.runCount ?? 0} runs in ${RUN_HISTORY_DAYS} days`,
    lastRun
      ? `last run ${lastRun.status} ${formatToolTime(lastRun.createdAt, context.timeZone)}`
      : 'no runs yet',
  ];
  return `${automation.id} "${automation.name}" [${parts.join('; ')}]`;
}

export function describeState(automation: AutomationEntity): string {
  if (!automation.isPaused) return 'active';
  return `paused (${automation.pausedReason ?? 'user'})`;
}

/** When a schedule that is not a cron fires, in words. */
function describeSlots(config: ScheduleTriggerConfig): string {
  const at = `at ${String(config.hour).padStart(2, '0')}:${String(config.minute).padStart(2, '0')}`;
  switch (config.frequency) {
    case 'hourly':
      return `at minute ${config.minute}`;
    case 'weekly':
      return `on days ${(config.days ?? []).join(',')} (0 = Sunday) ${at}`;
    case 'monthly':
      return `on day ${config.dayOfMonth ?? 1} ${at}`;
    case 'once':
      return `on ${config.date ?? '?'} ${at}`;
    default:
      return at;
  }
}

/** One trigger in words: a schedule with its zone and next slot, the GitHub event it listens for, or the mail it watches. */
export function describeTrigger(
  trigger: AutomationTriggerProps,
  context: Pick<BotToolCallContext, 'timeZone'>,
): string {
  if (trigger.source === 'schedule') {
    const { config } = trigger;
    if (config.frequency === 'cron') {
      const words = cronToEnglish(config.expression ?? '') ?? 'never';
      return `schedule cron "${config.expression ?? ''}" (${words}) ${trigger.timezone}, next ${trigger.nextFireAt ? formatToolTime(trigger.nextFireAt, context.timeZone) : 'none'}`;
    }
    return `schedule ${config.frequency} ${describeSlots(config)} ${trigger.timezone}, next ${trigger.nextFireAt ? formatToolTime(trigger.nextFireAt, context.timeZone) : 'none'}`;
  }
  if (trigger.source === 'webhook')
    return promptText('routines/tools-automation.describe-trigger-webhook');
  if (trigger.source === 'gmail') {
    const query = trigger.config.filter.op === 'equals' ? trigger.config.filter.value : null;
    const { track } = trigger.config;
    const described = promptText('routines/tools-automation.describe-trigger-gmail-mail-received', {
      connectionId: trigger.config.connectionId,
      query: query
        ? ` matching "${query}"`
        : ` ${promptText('routines/tools-automation.describe-trigger-every-new-message')}`,
    });
    return track
      ? `${described}${promptText('routines/tools-automation.describe-trigger-gmail-track', {
          keyAfter: track.keyAfter,
          states: track.states.join(', '),
          days: String(track.reconcileDays),
        })}`
      : described;
  }
  if (trigger.source === 'slack') {
    const { filter, threadReplies } = trigger.config;
    return promptText('routines/tools-automation.describe-trigger-slack-channel-message', {
      channels: trigger.config.channels.join(', '),
      author: filter.op === 'equals' ? ` from ${filter.value}` : '',
      threadReplies: threadReplies ? ', thread replies too' : '',
    });
  }
  const filter =
    trigger.config.filter.op === 'equals'
      ? ` where it equals "${trigger.config.filter.value}"`
      : '';
  return `${trigger.source} ${trigger.eventType} on ${trigger.config.repositories.join(', ') || 'any repository'}${filter}`;
}

function describeDigest(
  digest: AutomationRunDigest | undefined,
  context: BotToolCallContext,
): string {
  if (!digest || digest.runCount === 0) {
    return promptText('routines/tools-automation.describe-digest-runs-none-last', {
      runHistoryDays: String(RUN_HISTORY_DAYS),
    });
  }
  return [
    promptText('routines/tools-automation.describe-digest-runs-last-days', {
      runCount: String(digest.runCount),
      runHistoryDays: String(RUN_HISTORY_DAYS),
      running: digest.running ? ', one live now' : '',
    }),
    ...digest.lastRuns.map((run) => `  - ${describeRun(run, context)}`),
  ].join('\n');
}

function describeRun(run: RunReadModel, context: BotToolCallContext): string {
  const cause = [run.causeSummary.label, run.causeSummary.ref].filter(Boolean).join(' ');
  const when = formatToolTime(run.scheduledFor ?? run.createdAt, context.timeZone);
  const outcome =
    run.outcome === 'skipped' && run.skipReason ? `skipped (${run.skipReason})` : run.status;
  const session = run.sessionId
    ? `session ${run.sessionId}${run.branch ? ` on branch ${run.branch}` : ''}`
    : 'no session started';
  const parts = [`cause: ${run.cause}, ${cause}`, `status ${outcome}`, `at ${when}`, session];
  if (run.turn?.exitCode != null && run.turn.exitCode !== 0) {
    parts.push(`agent exited ${run.turn.exitCode}`);
  }
  return `run ${run.id} of ${run.automationId} "${run.automationName}"${run.automationDeleted ? ' (deleted)' : ''} [${parts.join('; ')}]`;
}

/** Where an automation's runs go, as a bot reads it. */
export function describePlace(revision: { place: string; hostId: HostId | null }): string {
  if (revision.place === 'host') return `on: host ${revision.hostId}`;
  if (revision.place === 'claude-cloud') {
    return promptText('routines/tools-automation.describe-place-claude-codes-cloud', {
      hostId: String(revision.hostId),
    });
  }
  return promptText('routines/tools-automation.describe-place-s-cloud-owners', {
    place: revision.place,
  });
}
