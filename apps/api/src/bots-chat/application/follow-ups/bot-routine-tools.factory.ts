import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  BOT_ROUTINE_NAME_MAX,
  BOT_ROUTINE_PROMPT_MAX,
  GMAIL_TRACK_PHRASE_MAX,
  GMAIL_TRACK_RECONCILE_DAYS_MAX,
  GMAIL_TRACK_STATES_MAX,
  GMAIL_TRIGGER_QUERY_MAX,
} from '@oppenheimer/shared';
import {
  CRON_MIN_GAP_MINUTES,
  cronToEnglish,
  GITHUB_EVENT_TYPES,
  SCHEDULE_FREQUENCIES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  SLACK_TRIGGER_CHANNELS_MAX,
} from '@oppenheimer/shared/automations';
import { z } from 'zod';
import { DeleteBotRoutineCommand } from '../../../automations/commands/delete-bot-routine/delete-bot-routine.command';
import { RunBotRoutineCommand } from '../../../automations/commands/run-bot-routine/run-bot-routine.command';
import {
  type BotRoutineChanges,
  SaveBotRoutineCommand,
} from '../../../automations/commands/save-bot-routine/save-bot-routine.command';
import type { AutomationEntity } from '../../../automations/domain/automation.entity';
import type { AutomationListing } from '../../../automations/domain/automation-read.types';
import { FindEveryBotRoutineQuery } from '../../../automations/queries/find-every-bot-routine/find-every-bot-routine.query';
import { ROUTINE_ACTIONS, routineCallAsks } from '../../domain/follow-ups/bot-routine.policy';
import { describeAccount } from '../../domain/tools/bot-mail-account.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { idempotencyKeyOf } from '../../domain/tools/bot-tool-idempotency.policy';
import { cut, formatToolList, formatToolTime } from '../../domain/tools/bot-tool-text.policy';
import { BotMailAccountsResolver } from '../tools/bot-mail-accounts.resolver';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';
import { describeTrigger } from './bot-automation-tools.factory';
import {
  GMAIL_TRACK_RECONCILE_DAYS_DEFAULT,
  routineTriggers,
} from './bot-routine-triggers.factory';

const TRIGGERS_MAX = 5;
/** How much of a routine's prompt the card that saves it shows, in characters. */
const PROMPT_ON_CARD_MAX = 160;
/** How much of each routine's prompt the list of them shows, in characters. */
const PROMPT_IN_LIST_MAX = 300;
/** When a schedule runs if the call names no time: 9:00 in its zone. */
const SCHEDULE_HOUR_DEFAULT = 9;
const SCHEDULE_MINUTE_DEFAULT = 0;

const scheduleTrigger = z.object({
  source: z.literal('schedule'),
  frequency: z
    .enum(SCHEDULE_FREQUENCIES)
    .describe(promptText('routines/tools.schedule-trigger-frequency')),
  hour: z
    .number()
    .int()
    .min(0)
    .max(23)
    .default(SCHEDULE_HOUR_DEFAULT)
    .describe(
      promptText('routines/tools.schedule-trigger-hour', {
        hourDefault: String(SCHEDULE_HOUR_DEFAULT),
      }),
    ),
  minute: z
    .number()
    .int()
    .min(0)
    .max(59)
    .default(SCHEDULE_MINUTE_DEFAULT)
    .describe(
      promptText('routines/tools.schedule-trigger-minute', {
        minuteDefault: String(SCHEDULE_MINUTE_DEFAULT),
      }),
    ),
  days: z
    .array(z.number().int().min(0).max(6))
    .optional()
    .describe(promptText('routines/tools.schedule-trigger-days')),
  day_of_month: z
    .number()
    .int()
    .min(1)
    .max(SCHEDULE_MAX_DAY_OF_MONTH)
    .optional()
    .describe(
      promptText('routines/tools.schedule-trigger-day-of-month', {
        dayOfMonthMax: String(SCHEDULE_MAX_DAY_OF_MONTH),
      }),
    ),
  date: z.string().optional().describe(promptText('routines/tools.schedule-trigger-date')),
  cron: z
    .string()
    .optional()
    .describe(
      promptText('routines/tools.schedule-trigger-cron', {
        cronGapMinutes: String(CRON_MIN_GAP_MINUTES),
      }),
    ),
  timezone: z.string().optional().describe(promptText('routines/tools.schedule-trigger-timezone')),
});

const githubTrigger = z.object({
  source: z.literal('github'),
  event: z.enum(GITHUB_EVENT_TYPES).describe(promptText('routines/tools.github-trigger-event')),
  repositories: z
    .array(z.number().int().positive())
    .min(1)
    .describe(promptText('routines/tools.github-trigger-repositories')),
  branch: z.string().optional().describe(promptText('routines/tools.github-trigger-branch')),
});

const gmailTrigger = z.object({
  source: z.literal('gmail'),
  account: z.string().min(1).describe(promptText('routines/tools.gmail-trigger-account')),
  query: z
    .string()
    .trim()
    .max(GMAIL_TRIGGER_QUERY_MAX)
    .optional()
    .describe(
      promptText('routines/tools.gmail-trigger-query', {
        mailQueryMax: String(GMAIL_TRIGGER_QUERY_MAX),
      }),
    ),
  track: z
    .object({
      key_after: z
        .string()
        .trim()
        .min(1)
        .max(GMAIL_TRACK_PHRASE_MAX)
        .describe(promptText('routines/tools.gmail-trigger-track-key-after')),
      states: z
        .array(z.string().trim().min(1).max(GMAIL_TRACK_PHRASE_MAX))
        .min(1)
        .max(GMAIL_TRACK_STATES_MAX)
        .describe(
          promptText('routines/tools.gmail-trigger-track-states', {
            statesMax: String(GMAIL_TRACK_STATES_MAX),
          }),
        ),
      reconcile_days: z
        .number()
        .int()
        .min(1)
        .max(GMAIL_TRACK_RECONCILE_DAYS_MAX)
        .optional()
        .describe(
          promptText('routines/tools.gmail-trigger-track-reconcile-days', {
            reconcileDaysMax: String(GMAIL_TRACK_RECONCILE_DAYS_MAX),
            reconcileDaysDefault: String(GMAIL_TRACK_RECONCILE_DAYS_DEFAULT),
          }),
        ),
    })
    .optional()
    .describe(promptText('routines/tools.gmail-trigger-track')),
});

const slackTrigger = z
  .object({
    source: z.literal('slack'),
    channels: z
      .array(z.string().trim().min(1).max(32))
      .min(1)
      .max(SLACK_TRIGGER_CHANNELS_MAX)
      .describe(
        promptText('routines/tools.slack-trigger-channels', {
          channelsMax: String(SLACK_TRIGGER_CHANNELS_MAX),
        }),
      ),
    author: z
      .string()
      .trim()
      .max(32)
      .optional()
      .describe(promptText('routines/tools.slack-trigger-author')),
    thread_replies: z
      .boolean()
      .optional()
      .describe(promptText('routines/tools.slack-trigger-thread-replies')),
  })
  .describe(promptText('routines/tools.slack-trigger'));

const webhookTrigger = z
  .object({ source: z.literal('webhook') })
  .describe(promptText('routines/tools.webhook-trigger'));

const routineTriggerSchema = z.union([
  scheduleTrigger,
  githubTrigger,
  gmailTrigger,
  slackTrigger,
  webhookTrigger,
]);

/**
 * One trigger of an automation (a session's), as a bot names it: a routine's
 * but a webhook or a Slack message, which start only a routine (a webhook URL
 * is a routine's own, a Slack message comes through the bot's Slack app).
 */
export const automationTriggerSchema = z.union([scheduleTrigger, githubTrigger, gmailTrigger]);

const routineInput = z.object({
  action: z.enum(ROUTINE_ACTIONS).describe(promptText('routines/tools.routine-action')),
  routine_id: z.uuid().optional().describe(promptText('routines/tools.routine-routine-id')),
  name: z
    .string()
    .trim()
    .min(1)
    .max(BOT_ROUTINE_NAME_MAX)
    .optional()
    .describe(promptText('routines/tools.routine-name', { nameMax: String(BOT_ROUTINE_NAME_MAX) })),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(BOT_ROUTINE_PROMPT_MAX)
    .optional()
    .describe(promptText('routines/tools.routine-prompt')),
  triggers: z
    .array(routineTriggerSchema)
    .min(1)
    .max(TRIGGERS_MAX)
    .optional()
    .describe(promptText('routines/tools.routine-triggers')),
  enabled: z.boolean().optional().describe(promptText('routines/tools.routine-enabled')),
});

const input = routineInput
  .refine((call) => call.action !== 'create' || (call.name && call.prompt && call.triggers), {
    message: promptText('routines/tools.input-message-create-needs-name'),
  })
  .refine((call) => ['list', 'create'].includes(call.action) || call.routine_id, {
    message: promptText('routines/tools.input-message-action-needs-routine'),
  });

type RoutineCall = z.output<typeof input>;

/**
 * A bot's own routines, as Grok Bot has them: one tool, made and changed in
 * chat. Which calls ask the owner first is `routineCallAsks`: everything but
 * listing and pausing, and a create in the turn of the person's own
 * `/schedule`. Every action answers the whole list again, so the bot never acts
 * on a stale picture.
 */
@Injectable()
export class BotRoutineToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'automations' as const;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly accounts: BotMailAccountsResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.updateRoutine()];
  }

  /**
   * One tool, two bindings of it: the asking one for the calls the owner
   * consents to and the direct one for the rest, picked per call by
   * `routineCallAsks`. The shared tool binding stays a yes or a no; the
   * per-call rule is this tool's own.
   */
  private updateRoutine(): BotToolDefinition {
    const asking = defineBotTool({ ...this.routineSpec(), asks: true });
    const direct = defineBotTool(this.routineSpec());
    return {
      ...asking,
      bind: (context) => {
        const ask = asking.bind(context);
        const run = direct.bind(context);
        return {
          ...ask,
          run: (call, options) => {
            const action = routineInput.shape.action.safeParse(actionOf(call));
            // An action the schema refuses goes to the asking binding, whose
            // own validation answers it as any bad call is answered.
            return action.success &&
              !routineCallAsks(action.data, context.ranCommand === 'schedule')
              ? run.run(call, options)
              : ask.run(call, options);
          },
        };
      },
    };
  }

  private routineSpec() {
    return {
      name: 'update_routine',
      scope: 'automations:write' as const,
      description: promptText('routines/tools.update-routine', {
        triggersMax: String(TRIGGERS_MAX),
        nameMax: String(BOT_ROUTINE_NAME_MAX),
        promptMax: String(BOT_ROUTINE_PROMPT_MAX),
        mailQueryMax: String(GMAIL_TRIGGER_QUERY_MAX),
        cronGapMinutes: String(CRON_MIN_GAP_MINUTES),
      }),
      input,
      normalize: (call: RoutineCall, context: BotToolCallContext) => this.checked(call, context),
      summarize: async (call: RoutineCall, context: BotToolCallContext) => {
        if (call.action === 'create') {
          const named = await this.accountNames(call, context);
          const when = (call.triggers ?? [])
            .map((trigger) => describeCall(trigger, named, context.timeZone))
            .join(' or ');
          return `Save routine "${call.name}": ${when}. ${cut(call.prompt ?? '', PROMPT_ON_CARD_MAX)}`;
        }
        const routine = await this.routineOf(call.routine_id, context);
        const verbs: Record<string, string> = {
          update: 'Change',
          resume: 'Resume',
          delete: 'Delete',
          run_now: 'Run',
        };
        const verb = verbs[call.action] ?? call.action;
        return `${verb} routine "${routine.name}"`;
      },
      run: async (call: RoutineCall, context: BotToolCallContext) => {
        await this.act(await this.checked(call, context), context);
        return this.listing(context);
      },
    };
  }

  /**
   * The call with its triggers checked, or the refusal that says what to
   * fix. A mail trigger's account is frozen to its connection id here, so
   * the card the owner approves stores the account it named.
   */
  private async checked(call: RoutineCall, context: BotToolCallContext): Promise<RoutineCall> {
    if (!call.triggers) return call;
    const triggers = await Promise.all(
      call.triggers.map(async (trigger) =>
        trigger.source === 'gmail'
          ? { ...trigger, account: (await this.accounts.one(context.owner, trigger.account)).id }
          : trigger,
      ),
    );
    const planned = routineTriggers(triggers, context.timeZone);
    if ('refusal' in planned) throw new BotToolRefusal(planned.refusal);
    return { ...call, triggers };
  }

  /** The address of each account a call's mail triggers name, by connection id. */
  private async accountNames(
    call: RoutineCall,
    context: BotToolCallContext,
  ): Promise<ReadonlyMap<string, string>> {
    if (!call.triggers?.some((trigger) => trigger.source === 'gmail')) return new Map();
    const connections = await this.accounts.all(context.owner);
    return new Map(connections.map((connection) => [connection.id, describeAccount(connection)]));
  }

  private async act(call: RoutineCall, context: BotToolCallContext): Promise<void> {
    const changes = (fields: RoutineCall): BotRoutineChanges => {
      const planned = fields.triggers ? routineTriggers(fields.triggers, context.timeZone) : null;
      return {
        name: fields.name,
        prompt: fields.prompt,
        triggers: planned && 'triggers' in planned ? planned.triggers : undefined,
        enabled: fields.enabled,
      };
    };
    const save = (routineId: string | null, routineChanges: BotRoutineChanges) =>
      this.commandBus.execute(
        new SaveBotRoutineCommand({
          scope: context.owner,
          botId: context.botId,
          routineId,
          changes: routineChanges,
          credentialScopes: context.credentialScopes,
        }),
      );
    if (call.action === 'list') return;
    if (call.action === 'create') {
      await save(null, changes(call));
      return;
    }
    const routine = await this.routineOf(call.routine_id, context);
    switch (call.action) {
      case 'update':
        await save(routine.id, { ...changes(call), enabled: undefined });
        return;
      case 'pause':
        await save(routine.id, { enabled: false });
        return;
      case 'resume':
        await save(routine.id, { enabled: true });
        return;
      case 'delete':
        await this.commandBus.execute(
          new DeleteBotRoutineCommand({
            scope: context.owner,
            botId: context.botId,
            routineId: routine.id,
          }),
        );
        return;
      case 'run_now':
        await this.commandBus.execute(
          new RunBotRoutineCommand({
            scope: context.owner,
            botId: context.botId,
            routineId: routine.id,
            idempotencyKey: idempotencyKeyOf(context.turnId, call),
          }),
        );
        return;
    }
  }

  /** One of this bot's routines; another bot's, or none, is refused in words. */
  private async routineOf(
    routineId: string | undefined,
    context: BotToolCallContext,
  ): Promise<AutomationEntity> {
    const { automations } = await this.routines(context);
    const routine = automations.find((candidate) => candidate.id === routineId);
    if (!routine) {
      throw new BotToolRefusal(
        promptText('routines/tools.routine-of', { routineId: routineId ?? '(none)' }),
      );
    }
    return routine;
  }

  private routines(context: BotToolCallContext): Promise<AutomationListing> {
    return this.queryBus.execute<FindEveryBotRoutineQuery, AutomationListing>(
      new FindEveryBotRoutineQuery({ scope: context.owner, botId: context.botId }),
    );
  }

  private async listing(context: BotToolCallContext): Promise<string> {
    const { automations, digests, webhooks } = await this.routines(context);
    return formatToolList(
      'Your routines',
      automations.map((routine) => {
        const lastRun = digests.get(routine.id)?.lastRuns[0];
        const parts = [
          routine.isPaused ? 'paused' : 'on',
          `when: ${routine.triggers.map((trigger) => describeTrigger(trigger, context)).join(' or ')}`,
          ...webhookUrlState(routine, webhooks),
          lastRun
            ? `last run ${lastRun.status} ${formatToolTime(lastRun.createdAt, context.timeZone)}`
            : 'no runs yet',
        ];
        return `${routine.id} "${routine.name}" [${parts.join('; ')}]\n  prompt: ${cut(routine.revision.prompt, PROMPT_IN_LIST_MAX)}`;
      }),
      promptText('routines/tools.listing'),
      { shown: automations.length, total: automations.length, hint: '' },
    );
  }
}

/** Whether a routine with a webhook trigger has its URL yet; nothing for any other routine. */
function webhookUrlState(
  routine: AutomationEntity,
  webhooks: AutomationListing['webhooks'],
): string[] {
  if (!routine.triggers.some((trigger) => trigger.source === 'webhook')) return [];
  return [
    promptText(
      webhooks?.has(routine.id)
        ? 'routines/tools.describe-webhook-issued'
        : 'routines/tools.describe-webhook-not-issued',
    ),
  ];
}

/** A trigger as the card states it, before it is saved. */
function describeCall(
  trigger: NonNullable<RoutineCall['triggers']>[number],
  accounts: ReadonlyMap<string, string>,
  timeZone: string,
): string {
  if (trigger.source === 'gmail') {
    const account = accounts.get(trigger.account) ?? trigger.account;
    const watched = `${account}${trigger.query ? ` matching "${trigger.query}"` : ''}`;
    return trigger.track
      ? promptText('routines/tools.describe-call-gmail-track', {
          keyAfter: trigger.track.key_after,
          watched,
          states: trigger.track.states.join(', '),
        })
      : `new mail in ${watched}`;
  }
  if (trigger.source === 'github') {
    return `GitHub ${trigger.event}${trigger.branch ? ` on ${trigger.branch}` : ''}`;
  }
  if (trigger.source === 'webhook')
    return promptText('routines/tools-automation.describe-trigger-webhook');
  if (trigger.source === 'slack') {
    const who = trigger.author ? ` from ${trigger.author}` : '';
    const replies = trigger.thread_replies ? ', thread replies too' : '';
    return `new Slack messages in ${trigger.channels.join(', ')}${who}${replies}`;
  }
  // The zone it is saved in, so a yes to 09:00 is a yes to whose 09:00.
  const zone = trigger.timezone ?? timeZone;
  if (trigger.frequency === 'cron') {
    // The owner approves words, never the raw fields.
    return `${cronToEnglish(trigger.cron ?? '') ?? 'a custom schedule'} (${zone})`;
  }
  const at = `${String(trigger.hour).padStart(2, '0')}:${String(trigger.minute).padStart(2, '0')}`;
  return trigger.frequency === 'hourly'
    ? `hourly at minute ${trigger.minute}`
    : `${trigger.frequency} at ${at} (${zone})`;
}

/** The action a raw call names, before the schema has read it. */
function actionOf(call: unknown): unknown {
  return typeof call === 'object' && call !== null && 'action' in call ? call.action : undefined;
}
