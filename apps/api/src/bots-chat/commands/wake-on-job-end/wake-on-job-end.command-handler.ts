import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { botIdSchema } from '@oppenheimer/shared';
import { BOT_HOME_READER } from '../../../bots/bots.di-tokens';
import type { BotHomeReader } from '../../../bots/database/bot.repository.port';
import { BotOwnerScopeResolver } from '../../application/turns/bot-owner-scope.resolver';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { jobWakeTurn } from '../../domain/turns/bot-job-wake.policy';
import { jobWakeTurnOf } from '../../domain/turns/bot-wake-turn.factory';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { WakeOnJobEndCommand } from './wake-on-job-end.command';

/**
 * A job a bot started on its host ended: the bot is woken in the
 * conversation of the turn that started it, with that turn's scopes and
 * zone, never wider. Only the bot's own home host is heard, and only for a
 * turn of that bot. The turn is keyed by the job, so the runner sending the
 * end again after a reconnect queues nothing more. A bot gone, a host that
 * is not its home, or a job started outside a turn wakes nobody.
 */
@CommandHandler(WakeOnJobEndCommand)
export class WakeOnJobEndCommandHandler implements ICommandHandler<WakeOnJobEndCommand, void> {
  private readonly logger = new Logger(WakeOnJobEndCommandHandler.name);

  constructor(
    @Inject(BOT_HOME_READER) private readonly bots: BotHomeReader,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly owners: BotOwnerScopeResolver,
  ) {}

  async execute({ hostId, ended, metadata }: WakeOnJobEndCommand): Promise<void> {
    const skip = (why: string) =>
      this.logger.log({
        message: 'Job end skipped',
        reason: why,
        hostId,
        botId: ended.bot,
        jobId: ended.job.id,
      });
    const botId = botIdSchema.safeParse(ended.bot);
    if (!botId.success) return skip('not_home_host');
    const found = await this.bots.findForHomeHost(hostId, botId.data);
    if (found.isNone()) return skip('not_home_host');
    const bot = found.unwrap();
    if (!ended.turn) return skip('no_turn');
    const startedBy = await this.turns.findForRun(ended.turn);
    if (startedBy.isNone() || startedBy.unwrap().botId !== bot.id) {
      return skip('turn_of_another_bot');
    }
    const ownerUserId = bot.createdByUserId;
    const owner = ownerUserId ? await this.owners.resolve(bot.organizationId, ownerUserId) : null;
    if (!ownerUserId || !owner) return skip('no_owner');

    const { turn, opening } = jobWakeTurn(
      jobWakeTurnOf(startedBy.unwrap(), bot, ownerUserId),
      ended.job,
    );
    const queued = await this.turns.enqueueOnce(turn, opening, metadata.correlationId, null);
    if (queued.outcome === 'staged' || queued.outcome === 'waiting') {
      await this.stream.publish(bot.id, { type: 'turn', turnId: queued.turnId, status: 'queued' });
    }
  }
}
