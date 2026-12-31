import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { BotEngineEvent } from '@oppenheimer/backend-agents';
import { Clock, loggedStack } from '@oppenheimer/backend-core';
import { BotChannelAsItGoesFactory } from '../../application/channels/bot-channel-as-it-goes.factory';
import { BotTurnAftermathPolicy } from '../../application/turns/bot-turn-aftermath.policy';
import { BotTurnContextResolver } from '../../application/turns/bot-turn-context.resolver';
import { BotTurnFailureReportPolicy } from '../../application/turns/bot-turn-failure-report.policy';
import { BotTurnKeyFailoverResolver } from '../../application/turns/bot-turn-key-failover.resolver';
import { TurnCancelWatchFactory } from '../../application/turns/turn-cancel-watch.factory';
import { thrownFailure } from '../../application/turns/turn-transcript.policy';
import { TurnWriteFactory } from '../../application/turns/turn-write.factory';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { RunBotTurnCommand } from './run-bot-turn.command';

/**
 * Runs one turn: claims it (one running turn per bot), reads
 * what it needs, runs the engine on the provider's keys in turn
 * (`BotTurnKeyFailoverResolver`) with its steering (unless what it read says
 * the turn takes none, or has nothing left to say, and so ends at once),
 * hands what the transcript writes to the turn's writer (`TurnWriteFactory`,
 * which on a channel also sends as it goes: `BotChannelAsItGoesFactory`),
 * then records how it ended, makes the bot's next queued turn due and asks
 * what the bot's upkeep is owed (`BotTurnAftermathPolicy`). A turn found running was a
 * worker that died under it, and fails rather than running twice. A failure
 * that is ours to fix is reported (`BotTurnFailureReportPolicy`).
 */
@CommandHandler(RunBotTurnCommand)
export class RunBotTurnCommandHandler implements ICommandHandler<RunBotTurnCommand, void> {
  private readonly logger = new Logger(RunBotTurnCommandHandler.name);

  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly context: BotTurnContextResolver,
    private readonly cancelWatch: TurnCancelWatchFactory,
    private readonly aftermath: BotTurnAftermathPolicy,
    private readonly keys: BotTurnKeyFailoverResolver,
    private readonly writes: TurnWriteFactory,
    private readonly failures: BotTurnFailureReportPolicy,
    private readonly asItGoes: BotChannelAsItGoesFactory,
    private readonly clock: Clock,
  ) {}

  async execute({ turnId, metadata }: RunBotTurnCommand): Promise<void> {
    const turn = await this.claim(turnId, metadata.correlationId);
    if (!turn) return;
    await this.run(turn);
    await this.close(turn, metadata.correlationId);
  }

  /** The turn, now running on this worker; null when there is nothing to run. */
  private async claim(turnId: string, correlationId: string): Promise<BotTurnEntity | null> {
    const found = await this.turns.findForRun(turnId);
    if (found.isNone()) return null;
    const turn = found.unwrap();
    const now = this.clock.now().toDate();
    if (turn.status === 'running') {
      turn.abandon(now);
      await this.close(turn, correlationId);
      return null;
    }
    if (turn.status !== 'queued') return null;
    turn.start(now);
    // Busy: another turn of the bot runs, and stages this one when it ends.
    if ((await this.turns.claim(turn)) !== 'claimed') return null;
    await this.writes.announce(turn);
    return turn;
  }

  /** Runs the engine and ends the turn with how it went, a failure included. */
  private async run(turn: BotTurnEntity): Promise<void> {
    const watch = this.cancelWatch.watch(turn.id);
    let scratchDir: string | undefined;
    try {
      const now = this.clock.now().toDate();
      const shape = await this.context.resolve(turn, now);
      if (!shape) {
        turn.end('completed', now);
        return;
      }
      scratchDir = await mkdtemp(join(tmpdir(), 'bot-'));
      const write = await this.asItGoes.wrap(turn, this.writes.writer(turn));
      const saw = (event: BotEngineEvent) => watch.saw(event);
      // A key out of credit hands the turn to the provider's next (`BotTurnKeyFailoverResolver`).
      const { transcript, credential } = await this.keys.run(turn, shape, {
        signal: watch.signal,
        scratchDir,
        write,
        saw,
      });
      transcript.endTurn(this.clock.now().toDate(), watch.interruption);
      this.failures.ended(turn);
      await this.keys.ended(turn, credential);
    } catch (error) {
      turn.end('failed', this.clock.now().toDate(), thrownFailure(error));
      if (this.failures.thrown(turn, error)) {
        this.logger.error({ message: 'A bot turn failed', turnId: turn.id }, loggedStack(error));
      }
    } finally {
      watch.stop();
      if (scratchDir) await rm(scratchDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async close(turn: BotTurnEntity, correlationId: string): Promise<void> {
    // Before it reads as ended: a chat that connects after never gets a snapshot of it.
    await this.stream.forget(turn.botId, turn.id);
    if (!(await this.turns.finish(turn, correlationId))) return;
    await this.writes.announce(turn);
    await this.aftermath.afterTurn(turn, correlationId);
  }
}
