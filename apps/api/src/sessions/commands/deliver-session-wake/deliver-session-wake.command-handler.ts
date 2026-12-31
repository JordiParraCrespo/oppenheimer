import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import type { SessionWakesPort } from '../../application/activity/session-wakes.port';
import { SessionPromptTyperResolver } from '../../application/terminal/session-prompt-typer.resolver';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { SESSION_WAKES, WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { DeliverSessionWakeCommand } from './deliver-session-wake.command';

/** How long a wake waits before it asks a busy agent again. */
export const WAKE_RETRY_MS = 60_000;
/** How many times it asks: a wake an agent has not taken in four hours is dropped. */
export const WAKE_MAX_ATTEMPTS = 240;

/**
 * Types a wake into its session:
 * the line, as a prompt from `{ kind: 'wake' }`, once the agent is at its
 * prompt. An agent at work or waiting on the person is asked again a minute
 * later, for four hours; so is a host that is offline. A session that is no
 * longer open has nobody to wake, and the wake is dropped.
 *
 * No person is behind a wake: the session's own agent asked for it, through
 * its host, so the session is read as the machine reads it.
 */
@CommandHandler(DeliverSessionWakeCommand)
export class DeliverSessionWakeCommandHandler
  implements ICommandHandler<DeliverSessionWakeCommand, void>
{
  private readonly logger = new Logger(DeliverSessionWakeCommandHandler.name);

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_WAKES)
    private readonly wakes: SessionWakesPort,
    private readonly typer: SessionPromptTyperResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeliverSessionWakeCommand): Promise<void> {
    const { wake } = command;
    const found = await this.sessions.findOneByIdForMachine(wake.sessionId);
    if (found.isNone()) return;
    const session = found.unwrap();
    // A session that is not running, or that never takes input here (a cloud
    // session, one no host started), has nobody to wake, now or later.
    if (session.state !== 'open' || session.inputRefusal) {
      this.logger.log({ message: 'Dropped a wake: the session takes no input', ...ids(wake) });
      return;
    }
    // Claimed per attempt: an attempt whose keys never reached the host is
    // logged undelivered, and the next attempt must be free to claim again.
    // A retry of the same attempt finds its own claim and types nothing.
    const typed = await this.typer.type(session, {
      commandId: `wake-${wake.wakeId}-${wake.attempt}`,
      text: wake.text,
      sender: { kind: 'wake', source: wake.source, wakeId: wake.wakeId },
    });
    if (typed.outcome === 'typed' || typed.outcome === 'claimed-before') return;
    if (wake.attempt + 1 >= WAKE_MAX_ATTEMPTS) {
      this.logger.warn({ message: 'Dropped a wake its agent never took', ...ids(wake) });
      return;
    }
    await this.wakes.schedule(
      { ...wake, attempt: wake.attempt + 1 },
      this.clock.now().add(Duration.milliseconds(WAKE_RETRY_MS)).toDate(),
      command.metadata.correlationId,
    );
  }
}

function ids(wake: { sessionId: SessionId; wakeId: string; source: string; attempt: number }) {
  return {
    sessionId: wake.sessionId,
    wakeId: wake.wakeId,
    source: wake.source,
    attempt: wake.attempt,
  };
}
