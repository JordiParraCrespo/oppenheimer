import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BOT_REPOSITORY } from '../../../bots/bots.di-tokens';
import type { BotRepositoryPort } from '../../../bots/database/bot.repository.port';
import { BotOwnerScopeResolver } from '../../application/bot-owner-scope.resolver';
import { BotTurnMapper } from '../../bot-turn.mapper';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { jobWakeTurn } from '../../domain/bot-job-wake.policy';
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
    @Inject(BOT_REPOSITORY) private readonly bots: BotRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly owners: BotOwnerScopeResolver,
    private readonly mapper: BotTurnMapper,
  ) {}

  async execute({ hostId, ended, metadata }: WakeOnJobEndCommand): Promise<void> {
    const skip = (why: string) =>
      this.logger.log({
        message: `Job end skipped: ${why}`,
        hostId,
        botId: ended.bot,
        jobId: ended.job.id,
      });
    const found = await this.bots.findForHomeHost(hostId, ended.bot);
    if (found.isNone()) return skip('the bot is gone or this is not its home host');
    const bot = found.unwrap();
    if (!ended.turn) return skip('it was started outside a turn');
    const startedBy = await this.turns.findForRun(ended.turn);
    if (startedBy.isNone() || startedBy.unwrap().botId !== bot.id) {
      return skip('the turn that started it is not this bot’s');
    }
    const ownerUserId = bot.createdByUserId;
    const owner = ownerUserId ? await this.owners.resolve(bot.organizationId, ownerUserId) : null;
    if (!ownerUserId || !owner) return skip('the bot has no owner in its workspace');

    const { turn, opening } = jobWakeTurn(
      this.mapper.toJobWakeTurnProps(startedBy.unwrap(), bot, ownerUserId),
      ended.job,
    );
    const queued = await this.turns.enqueueOnce(turn, opening, metadata.correlationId, null);
    if (queued.outcome === 'staged' || queued.outcome === 'waiting') {
      await this.stream.publish(bot.id, { type: 'turn', turnId: queued.turnId, status: 'queued' });
    }
  }
}
