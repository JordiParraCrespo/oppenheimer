import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError, Duration, loggedStack } from '@oppenheimer/backend-core';
import { ExceptionBase, isRefusedStatement } from '@oppenheimer/backend-ddd';
import type { Option } from 'oxide.ts';
import { BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type {
  BotTurnClaimOutcome,
  BotTurnRepositoryPort,
} from '../../database/bot-turn.repository.port';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/** How long each new try waits; the last one repeats. */
const WAITS: readonly Duration[] = [1, 2, 5, 15, 30].map((seconds) => Duration.seconds(seconds));
/** How long one read or write waits between its tries in all; each has its own. */
const LONGEST_OUTAGE = Duration.hours(1);

/**
 * A turn's pickup (`find`, `claim`) and its end (`finish`), each tried again for an
 * hour while the database is away. The turn's job runs once (`BOT_TURN_JOB_OPTIONS`),
 * so a turn that could not be picked up, or whose end could not be stored, keeps the
 * bot's place with no job left to move it, and every later message waits behind it.
 * What a turn reads and writes while it runs is not tried again here: it fails the turn.
 *
 * A write can land and lose its answer with the connection. The next try then finds
 * nothing to change, and the stored turn says whether it was this one.
 */
@Injectable()
export class BotTurnStoreResolver {
  private readonly logger = new Logger(BotTurnStoreResolver.name);

  constructor(@Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort) {}

  async find(turnId: string): Promise<Option<BotTurnEntity>> {
    const { answer } = await this.answered(turnId, () => this.turns.findForRun(turnId));
    return answer;
  }

  async claim(turn: BotTurnEntity): Promise<BotTurnClaimOutcome> {
    const { answer, again } = await this.answered(turn.id, () => this.turns.claim(turn));
    return answer === 'lost' && again && (await this.landed(turn)) ? 'claimed' : answer;
  }

  /** Whether this job ended the turn. */
  async finish(turn: BotTurnEntity, correlationId: string): Promise<boolean> {
    const { answer, again } = await this.answered(turn.id, () =>
      this.turns.finish(turn, correlationId),
    );
    return answer || (again && (await this.landed(turn)));
  }

  /** Whether an earlier try stored the turn, whose next write is then conditioned on what is stored. */
  private async landed(turn: BotTurnEntity): Promise<boolean> {
    const stored = await this.find(turn.id);
    if (stored.isNone() || !turn.isSameRunAs(stored.unwrap())) return false;
    turn.markPersisted();
    return true;
  }

  /** What `ask` answers, and whether an earlier try threw. A refusal is no outage. */
  private async answered<T>(
    turnId: string,
    ask: () => Promise<T>,
  ): Promise<{ answer: T; again: boolean }> {
    let waited = Duration.ZERO;
    for (let tries = 0; ; tries += 1) {
      try {
        return { answer: await ask(), again: tries > 0 };
      } catch (error) {
        const wait = WAITS[Math.min(tries, WAITS.length - 1)] as Duration;
        waited = waited.plus(wait);
        if (isRefusal(error) || waited.compareTo(LONGEST_OUTAGE) > 0) {
          this.logger.error({ message: 'A bot turn’s job gave up', turnId }, loggedStack(error));
          throw error;
        }
        this.logger.warn(
          { message: 'Could not read or store a bot turn; trying again', turnId },
          loggedStack(error),
        );
        await new Promise((resolve) => setTimeout(resolve, wait.toMilliseconds()));
      }
    }
  }
}

/** Whether the same try would fail again: a refusal of our own, or of Postgres's. */
function isRefusal(error: unknown): boolean {
  return error instanceof AppError || error instanceof ExceptionBase || isRefusedStatement(error);
}
