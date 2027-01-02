import { Inject, Injectable } from '@nestjs/common';
import { Clock, Duration, storableText } from '@oppenheimer/backend-core';
import {
  BOT_CHECK_BACK_ABOUT_MAX,
  BOT_FOLLOW_UP_CONDITION_MAX,
  BOT_FOLLOW_UP_EVIDENCE_MAX,
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATE_MAX,
  rfc3339InstantSchema,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { BOT_FOLLOW_UP_REPOSITORY, BOT_MESSAGE_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../../database/bot-follow-up.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import {
  BOT_CHECK_BACK_HORIZON_MS,
  BOT_CHECK_BACK_MAX_GAP_MINUTES,
  BOT_CHECK_BACK_MINUTES,
  checkBackBackoffText,
  checkBackChainOf,
} from '../../domain/follow-ups/bot-check-back.policy';
import { BotFollowUpEntity } from '../../domain/follow-ups/bot-follow-up.entity';
import {
  firstFollowUpJob,
  followUpDeadline,
  followUpOutcomeIsHeard,
} from '../../domain/follow-ups/bot-follow-up.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { formatToolTime } from '../../domain/tools/bot-tool-text.policy';
import {
  type BotToolAnswer,
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';
import { BotFollowUpResolver } from './bot-follow-up.resolver';
import { followUpLine, lastVerifiedText } from './bot-follow-up-text.policy';

const HORIZON_HOURS = String(Duration.milliseconds(BOT_CHECK_BACK_HORIZON_MS).toHours());

/**
 * What the model wrote, as Postgres can store it (no NUL), before the
 * follow-up judges it: the entity's checks, its condition key and the row
 * then read the same text, and text that was only NUL is refused, never
 * stored empty.
 */
function storable(text: string | undefined): string | null {
  if (text === undefined) return null;
  return storableText(text).trim() || null;
}
/** How many follow-ups `list_follow_ups` reads: the active ones, then the newest ended. */
const LIST_LIMIT = 20;
/** How many times a report that lost to another writer is made again on a fresh read. */
const REPORT_TRIES = 3;

/**
 * Follow-ups a bot promises:
 * `check_back` promises one, kept as a row whose checks go on by
 * themselves (`WakeOnFollowUpCommand`), a second promise of the same
 * condition answering the first; `report_check` is what a check found, in
 * the check's own turn, and says whether the person hears it;
 * `list_follow_ups` and `cancel_follow_up` read and stop them. None asks:
 * they only wake the bot, with a turn as narrow as the one that promised.
 */
@Injectable()
export class BotCheckBackToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'self' as const;

  constructor(
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_FOLLOW_UP_REPOSITORY) private readonly followUps: BotFollowUpRepositoryPort,
    private readonly ending: BotFollowUpResolver,
    private readonly clock: Clock,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.checkBack(), this.reportCheck(), this.listFollowUps(), this.cancelFollowUp()];
  }

  /** The follow-up whose check this turn is; null for a turn that is no check of a kept one. */
  private async followUpOf(context: BotToolCallContext): Promise<BotFollowUpEntity | null> {
    if (context.origin !== 'check_back') return null;
    const opening = await this.messages.findOpening(context.organizationId, context.turnId);
    const chain = checkBackChainOf(opening.isSome() ? opening.unwrap().event : null);
    if (!chain) return null;
    const found = await this.followUps.findOne(context.organizationId, chain.chainId);
    if (found.isNone()) return null;
    const followUp = found.unwrap();
    return followUp.botId === context.botId ? followUp : null;
  }

  private checkBack(): BotToolDefinition {
    return defineBotTool({
      name: 'check_back',
      scope: 'bots:write',
      // A check is its own origin and lane, so a turn denied tools by why it
      // exists would hand its check what it was denied: a GitHub ask's check
      // could comment again in the owner's name, and a goal's renew the goal.
      notOn: ['github', 'goal'],
      description: promptText('core/tools-check-back.check-back', {
        backoff: checkBackBackoffText(),
        maxGapMinutes: String(BOT_CHECK_BACK_MAX_GAP_MINUTES),
        horizonHours: HORIZON_HOURS,
      }),
      input: z.object({
        about: z
          .string()
          .trim()
          .min(1)
          .max(BOT_CHECK_BACK_ABOUT_MAX)
          .describe(promptText('core/tools-check-back.check-back-about')),
        condition: z
          .string()
          .trim()
          .min(1)
          .max(BOT_FOLLOW_UP_CONDITION_MAX)
          .optional()
          .describe(promptText('core/tools-check-back.check-back-condition')),
        deadline: rfc3339InstantSchema.optional().describe(
          promptText('core/tools-check-back.check-back-deadline', {
            horizonHours: HORIZON_HOURS,
          }),
        ),
        notify: z
          .enum(BOT_FOLLOW_UP_NOTIFY)
          .optional()
          .describe(promptText('core/tools-check-back.check-back-notify')),
        minutes: z
          .number()
          .int()
          .min(BOT_CHECK_BACK_MINUTES.min)
          .max(BOT_CHECK_BACK_MINUTES.max)
          .optional()
          .describe(
            promptText('core/tools-check-back.check-back-minutes', {
              minutesMin: String(BOT_CHECK_BACK_MINUTES.min),
              minutesMax: String(BOT_CHECK_BACK_MINUTES.max),
            }),
          ),
      }),
      run: async (input, context) => {
        // A check starts a turn with no bot chain, so one set on a turn another
        // bot asked would slip the chain's depth, budget and cycle limits.
        if (context.lane === 'bots') {
          throw new BotToolRefusal(promptText('core/tools-check-back.check-back-not-for-bots'));
        }
        const now = this.clock.now().toDate();
        const deadline = followUpDeadline(input.deadline ? new Date(input.deadline) : null, now);
        const zone = context.timeZone;
        if (deadline.kind === 'past') {
          throw new BotToolRefusal(
            promptText('core/tools-check-back.check-back-deadline-past', {
              deadline: formatToolTime(deadline.deadlineAt, zone),
            }),
          );
        }
        if (deadline.kind === 'beyond_horizon') {
          throw new BotToolRefusal(
            promptText('core/tools-check-back.check-back-deadline-beyond', {
              horizonHours: HORIZON_HOURS,
              horizon: formatToolTime(deadline.horizonAt, zone),
            }),
          );
        }
        const followUp = BotFollowUpEntity.start({
          organizationId: context.organizationId,
          botId: context.botId,
          originTurnId: context.turnId,
          conversationId: context.conversationId,
          target: storable(input.about) ?? '',
          condition: storable(input.condition),
          notify: input.notify ?? 'changes',
          deadlineAt: deadline.deadlineAt,
          credentialScopes: context.credentialScopes,
          timeZone: context.timeZone,
          now,
        });
        const own = await this.followUpOf(context);
        if (own?.conditionKey === followUp.conditionKey) {
          throw new BotToolRefusal(
            promptText('core/tools-check-back.check-back-in-its-look', { followUpId: own.id }),
          );
        }
        if (context.budget.once('check_back', followUp.id) !== null) {
          return promptText('core/tools-check-back.check-back-already-set');
        }
        const job = firstFollowUpJob(followUp, now, input.minutes ?? null);
        let started: Awaited<ReturnType<BotFollowUpRepositoryPort['start']>>;
        try {
          started = await this.followUps.start(followUp, job, null);
        } catch (error) {
          // Nothing was stored, so the turn's one follow-up is still to set.
          context.budget.release('check_back');
          throw error;
        }
        if (started.kind === 'existing') {
          context.budget.release('check_back');
          return this.describeExisting(started.followUp, zone);
        }
        return promptText('core/tools-check-back.check-back-set', {
          followUpId: followUp.id,
          at: formatToolTime(job.at, zone),
          deadline: formatToolTime(followUp.deadlineAt, zone),
        });
      },
    });
  }

  private describeExisting(followUp: BotFollowUpEntity, zone: string): string {
    return promptText('core/tools-check-back.check-back-existing', {
      followUpId: followUp.id,
      startedAt: formatToolTime(followUp.createdAt, zone),
      looks: String(followUp.looks),
      lastVerified: lastVerifiedText(followUp, zone),
      next: followUp.nextCheckAt ? formatToolTime(followUp.nextCheckAt, zone) : '-',
      deadline: formatToolTime(followUp.deadlineAt, zone),
    });
  }

  private reportCheck(): BotToolDefinition {
    return defineBotTool({
      name: 'report_check',
      scope: 'bots:write',
      notOn: ['github', 'goal'],
      description: promptText('core/tools-check-back.report-check', {
        stateMax: String(BOT_FOLLOW_UP_STATE_MAX),
        evidenceMax: String(BOT_FOLLOW_UP_EVIDENCE_MAX),
      }),
      input: z.object({
        outcome: z
          .enum(BOT_FOLLOW_UP_OUTCOMES)
          .describe(promptText('core/tools-check-back.report-check-outcome')),
        state: z
          .string()
          .trim()
          .min(1)
          .max(BOT_FOLLOW_UP_STATE_MAX)
          .optional()
          .describe(promptText('core/tools-check-back.report-check-state')),
        evidence: z
          .string()
          .trim()
          .min(1)
          .max(BOT_FOLLOW_UP_EVIDENCE_MAX)
          .optional()
          .describe(promptText('core/tools-check-back.report-check-evidence')),
      }),
      run: async (input, context): Promise<string | BotToolAnswer> => {
        if (!(await this.followUpOf(context))) {
          return promptText('core/tools-check-back.report-check-no-follow-up');
        }
        if ((input.outcome === 'done' || input.outcome === 'changed') && !storable(input.state)) {
          throw new BotToolRefusal(promptText('core/tools-check-back.report-check-needs-state'));
        }
        if (context.budget.once('report_check', input.outcome) !== null) {
          return promptText('core/tools-check-back.report-check-already');
        }
        try {
          return await this.record(input, context);
        } catch (error) {
          // Nothing was recorded, so the turn's one report is still to make.
          context.budget.release('report_check');
          throw error;
        }
      },
    });
  }

  /**
   * Records the check on the follow-up as it is now: one cancelled, done or
   * expired meanwhile takes nothing, and the person hears nothing of this
   * check (its words are dropped with the turn's quiet end).
   */
  private async record(
    input: { outcome: (typeof BOT_FOLLOW_UP_OUTCOMES)[number]; state?: string; evidence?: string },
    context: BotToolCallContext,
  ): Promise<BotToolAnswer> {
    const zone = context.timeZone;
    for (let tries = 1; ; tries += 1) {
      const followUp = await this.followUpOf(context);
      if (!followUp?.active) {
        return {
          content: promptText('core/tools-check-back.report-check-ended', {
            followUpId: followUp?.id ?? '-',
            status: followUp?.status ?? 'cancelled',
          }),
          quiet: true,
        };
      }
      followUp.record(
        input.outcome,
        { state: storable(input.state), evidence: storable(input.evidence) },
        this.clock.now().toDate(),
      );
      if (!(await this.followUps.write(followUp, null, null))) {
        // allow(plain-error): only the bot waits: its call is answered as a failed one
        if (tries >= REPORT_TRIES) throw new Error(`Follow-up ${followUp.id} kept moving`);
        continue;
      }
      const next = followUp.nextCheckAt ? formatToolTime(followUp.nextCheckAt, zone) : '-';
      if (input.outcome === 'done') {
        return {
          content: promptText('core/tools-check-back.report-check-done', {
            followUpId: followUp.id,
          }),
        };
      }
      if (input.outcome === 'unverified') {
        return {
          content: promptText('core/tools-check-back.report-check-unverified', { next }),
          quiet: true,
        };
      }
      if (followUpOutcomeIsHeard(input.outcome, followUp.notify)) {
        return { content: promptText('core/tools-check-back.report-check-heard', { next }) };
      }
      return {
        content: promptText('core/tools-check-back.report-check-quiet', { next }),
        quiet: true,
      };
    }
  }

  private listFollowUps(): BotToolDefinition {
    return defineBotTool({
      name: 'list_follow_ups',
      scope: 'bots:read',
      description: promptText('core/tools-check-back.list-follow-ups', {
        listLimit: String(LIST_LIMIT),
      }),
      input: z.object({}),
      run: async (_input, context) => {
        const followUps = await this.followUps.findForBot(
          context.organizationId,
          context.botId,
          LIST_LIMIT,
        );
        if (followUps.length === 0) return promptText('core/tools-check-back.list-follow-ups-none');
        return followUps.map((followUp) => followUpLine(followUp, context.timeZone)).join('\n');
      },
    });
  }

  private cancelFollowUp(): BotToolDefinition {
    return defineBotTool({
      name: 'cancel_follow_up',
      scope: 'bots:write',
      description: promptText('core/tools-check-back.cancel-follow-up'),
      input: z.object({
        follow_up_id: z.uuid().describe(promptText('core/tools-check-back.cancel-follow-up-id')),
      }),
      run: async (input, context) => {
        const result = await this.ending.cancel(
          context.organizationId,
          context.botId,
          input.follow_up_id,
          null,
        );
        if (result.outcome === 'missing') {
          throw new BotToolRefusal(
            promptText('core/tools-check-back.cancel-follow-up-unknown', {
              followUpId: input.follow_up_id,
            }),
          );
        }
        if (result.outcome === 'ended') {
          return promptText('core/tools-check-back.cancel-follow-up-ended', {
            followUpId: result.followUp.id,
            status: result.followUp.status,
          });
        }
        return promptText('core/tools-check-back.cancel-follow-up-done', {
          followUpId: result.followUp.id,
        });
      },
    });
  }
}
