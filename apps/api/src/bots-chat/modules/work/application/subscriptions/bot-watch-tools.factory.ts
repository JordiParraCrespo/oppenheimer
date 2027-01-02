import { Inject, Injectable } from '@nestjs/common';
import { TERMINAL_WATCH_PATTERN_MAX } from '@oppenheimer/shared/protocol';
import { z } from 'zod';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import {
  BOT_SESSION_WAIT_DEFAULT_SECONDS,
  BOT_SESSION_WAIT_MAX_SECONDS,
  BOT_SESSION_WAIT_MIN_SECONDS,
  BOT_SESSION_WAITS_PER_TURN,
} from '../../domain/sessions/bot-session-wait.policy';
import {
  BOT_SUBSCRIPTION_PURPOSE_MAX,
  BOT_SUBSCRIPTION_UNTIL,
  BOT_SUBSCRIPTION_WAKE_LIMIT,
  BOT_SUBSCRIPTIONS_PER_BOT,
  checkInAnswer,
  liveTaskOf,
} from '../../domain/subscriptions/bot-subscription.policy';
import { BOT_SUBSCRIPTION_REPOSITORY } from '../../work.di-tokens';
import { BotSessionWaitResolver } from '../sessions/bot-session-wait.resolver';
import { BotSessionWatchResolver } from '../sessions/bot-session-watch.resolver';
import { describePatternWatch, describeWatch, describeWatchStarted } from './bot-watch-text.policy';

/**
 * Following sessions: watch one, stop watching it, list what is watched, or
 * wait on one inside the turn, a bounded `wait_for_session`. None asks: a watch
 * only wakes the bot when a session a person or an approved call started moves,
 * it is bounded by its task or the wake limit, and it can be undone.
 * `sessions_start` subscribes on its own.
 */
@Injectable()
export class BotWatchToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'sessions' as const;

  constructor(
    private readonly watches: BotSessionWatchResolver,
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    private readonly waits: BotSessionWaitResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.watchSession(), this.unwatchSession(), this.listWatches(), this.waitForSession()];
  }

  private watchSession(): BotToolDefinition {
    return defineBotTool({
      name: 'watch_session',
      scope: 'sessions:read',
      description: promptText('sessions/tools-watch.watch-session', {
        subscriptionWakeLimit: String(BOT_SUBSCRIPTION_WAKE_LIMIT),
        subscriptionsPerBot: String(BOT_SUBSCRIPTIONS_PER_BOT),
      }),
      input: z.object({
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools-watch.watch-session-session-id')),
        until: z
          .enum(BOT_SUBSCRIPTION_UNTIL)
          .optional()
          .describe(promptText('sessions/tools-watch.watch-session-until')),
        purpose: z
          .string()
          .min(1)
          .max(BOT_SUBSCRIPTION_PURPOSE_MAX)
          .optional()
          .describe(promptText('sessions/tools-watch.watch-session-purpose')),
        pattern: z
          .string()
          .min(1)
          .max(TERMINAL_WATCH_PATTERN_MAX)
          .optional()
          .describe(promptText('sessions/tools-watch.watch-session-pattern')),
      }),
      run: async (input, context) => {
        const { subscription, session } = await this.watches.watch(context, input.session_id, {
          until: input.until ?? 'task',
          purpose: input.purpose ?? null,
          from: 'now',
        });
        const live = liveTaskOf(subscription.watchedTurn, session.latestTurn);
        if (live !== null) {
          await this.watches.stageLooks(subscription, session, live);
        }
        const answer = [describeWatchStarted(subscription, session), checkInAnswer(live !== null)]
          .filter(Boolean)
          .join(' ');
        if (!input.pattern) return answer;
        const hints = await this.watches.watchTerminal(context, subscription, input.pattern);
        return `${answer} ${describePatternWatch(input.pattern, hints)}`;
      },
    });
  }

  private unwatchSession(): BotToolDefinition {
    return defineBotTool({
      name: 'unwatch_session',
      scope: 'sessions:read',
      description: promptText('sessions/tools-watch.unwatch-session', {
        subscriptionsPerBot: String(BOT_SUBSCRIPTIONS_PER_BOT),
      }),
      input: z.object({
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools-watch.unwatch-session-session-id')),
      }),
      run: async (input, context) => {
        // Its terminal watch goes too, if it had one: nobody else is woken by it.
        const followed = (
          await this.subscriptions.findForBot(
            context.organizationId,
            context.botId,
            BOT_SUBSCRIPTIONS_PER_BOT,
          )
        ).find((subscription) => subscription.resourceId === input.session_id);
        if (followed) await this.watches.release(followed);
        const removed = await this.subscriptions.unsubscribe(
          context.organizationId,
          context.botId,
          input.session_id,
        );
        return removed
          ? promptText('sessions/tools-watch.unwatch-session-longer-follow-session', {
              sessionId: input.session_id,
            })
          : promptText('sessions/tools-watch.unwatch-session-were-following-session', {
              sessionId: input.session_id,
            });
      },
    });
  }

  private listWatches(): BotToolDefinition {
    return defineBotTool({
      name: 'list_watches',
      scope: 'sessions:read',
      readOnly: true,
      description: promptText('sessions/tools-watch.list-watches'),
      input: z.object({}),
      run: async (_input, context) => {
        const watched = await this.subscriptions.findForBot(
          context.organizationId,
          context.botId,
          BOT_SUBSCRIPTIONS_PER_BOT,
        );
        if (!watched.length)
          return promptText('sessions/tools-watch.list-watches-follow-sessions-pull');
        return watched
          .map((subscription) => describeWatch(subscription, context.timeZone))
          .join('\n');
      },
    });
  }

  private waitForSession(): BotToolDefinition {
    return defineBotTool({
      name: 'wait_for_session',
      scope: 'sessions:read',
      description: promptText('sessions/tools-watch.wait-for-session', {
        sessionWaitMaxSeconds: String(BOT_SESSION_WAIT_MAX_SECONDS),
      }),
      input: z.object({
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools-watch.wait-for-session-session-id')),
        seconds: z
          .number()
          .int()
          .min(BOT_SESSION_WAIT_MIN_SECONDS)
          .max(BOT_SESSION_WAIT_MAX_SECONDS)
          .default(BOT_SESSION_WAIT_DEFAULT_SECONDS)
          .describe(
            promptText('sessions/tools-watch.wait-for-session-seconds', {
              sessionWaitMinSeconds: String(BOT_SESSION_WAIT_MIN_SECONDS),
              sessionWaitDefaultSeconds: String(BOT_SESSION_WAIT_DEFAULT_SECONDS),
              sessionWaitMaxSeconds: String(BOT_SESSION_WAIT_MAX_SECONDS),
            }),
          ),
      }),
      run: async (input, context, signal) => {
        if (!context.budget.take('wait_for_session', BOT_SESSION_WAITS_PER_TURN)) {
          throw new BotToolRefusal(
            promptText('sessions/tools-watch.wait-for-session-have-waited-times'),
          );
        }
        return {
          content: await this.waits.wait(context, input.session_id, input.seconds, signal),
          sessionId: input.session_id,
        };
      },
    });
  }
}
