import { Injectable } from '@nestjs/common';
import {
  BOT_PLAN_WATCH_SCOPES,
  BOT_TASK_WAKE_DEFAULT,
  BOT_TASK_WAKE_EVENTS,
  type BotPlanWatchScope,
  type PlanTaskEventKind,
} from '@oppenheimer/shared';
import { z } from 'zod';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import {
  BOT_SUBSCRIPTION_PURPOSE_MAX,
  BOT_SUBSCRIPTIONS_PER_BOT,
} from '../../domain/subscriptions/bot-subscription.policy';
import { BotPlanWatchResolver } from './bot-plan-watch.resolver';

/** What each change a bot can follow means, for the tools' descriptions. */
const EVENTS_HELP = promptText('plan/tools-watch.events-help');

const eventsInput = z
  .array(z.enum(BOT_TASK_WAKE_EVENTS))
  .min(1)
  .optional()
  .describe(
    promptText('plan/tools-watch.events', {
      taskWakeDefault: BOT_TASK_WAKE_DEFAULT.join(', '),
      eventsHelp: EVENTS_HELP,
    }),
  );

const scopeInput = z
  .enum(BOT_PLAN_WATCH_SCOPES)
  .default('project')
  .describe(promptText('plan/tools-watch.scope'));

const purposeInput = z
  .string()
  .min(1)
  .max(BOT_SUBSCRIPTION_PURPOSE_MAX)
  .optional()
  .describe(promptText('plan/tools-watch.purpose'));

/**
 * Following the plan: watch a project's tasks, or one milestone's, and stop,
 * one tool each with the scope as a field.
 * `list_watches` lists them with the sessions and pull requests followed.
 * Neither asks, as `watch_session` does not: a watch only reads, wakes the bot
 * when a person or another agent changes a task, and can be undone. Only what
 * the owner can read.
 */
@Injectable()
export class BotPlanWatchToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'plan' as const;

  constructor(private readonly watches: BotPlanWatchResolver) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.watch(), this.unwatch()];
  }

  private watch(): BotToolDefinition {
    return defineBotTool({
      name: 'plan_watch',
      scope: 'tasks:read',
      description: promptText('plan/tools-watch.plan-watch', {
        subscriptionsPerBot: String(BOT_SUBSCRIPTIONS_PER_BOT),
      }),
      input: z.object({
        scope: scopeInput,
        id: z.uuid().describe(promptText('plan/tools-watch.plan-watch-id')),
        events: eventsInput,
        purpose: purposeInput,
      }),
      run: (input, context) =>
        this.follow(context, input.scope, input.id, input.events, input.purpose),
    });
  }

  private unwatch(): BotToolDefinition {
    return defineBotTool({
      name: 'plan_unwatch',
      scope: 'tasks:read',
      description: promptText('plan/tools-watch.plan-unwatch'),
      input: z.object({
        scope: scopeInput,
        id: z.uuid().describe(promptText('plan/tools-watch.plan-unwatch-id')),
      }),
      run: (input, context) => this.stop(context, input.scope, input.id),
    });
  }

  private async follow(
    context: BotToolCallContext,
    scope: BotPlanWatchScope,
    id: string,
    events: readonly PlanTaskEventKind[] | undefined,
    purpose: string | undefined,
  ): Promise<string> {
    const taskEvents = events ?? BOT_TASK_WAKE_DEFAULT;
    const { name } = await this.watches.watch(context, { scope, id, taskEvents }, purpose ?? null);
    return promptText('plan/tools-watch.follow', {
      scope,
      name,
      id,
      taskEvents: taskEvents.join(', '),
    });
  }

  private async stop(
    context: BotToolCallContext,
    scope: BotPlanWatchScope,
    id: string,
  ): Promise<string> {
    const removed = await this.watches.unwatch(context, scope, id);
    return promptText(removed ? 'plan/tools-watch.unwatched' : 'plan/tools-watch.not-followed', {
      scope,
      id,
    });
  }
}
