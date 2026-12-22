import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import type { RunnerLink } from '../../links/application/link-registry.port';
import type { SessionSpawnPort } from '../../sessions/application/session-spawn.port';
import { SessionErrors } from '../../sessions/domain/sessions.errors';
import { SESSION_SPAWN } from '../../sessions/sessions.di-tokens';
import { childNotStartedLog } from './session-spawn-log.util';

/**
 * `session.spawn` → `session.spawned`: a session's agent asked its host for a
 * child (`runner sessions run`). The link is the proof of which host asks;
 * `sessions/` decides the rest. A refusal goes back as a `command.failed`
 * with the ask's `requestId` and the catalog code, which the runner prints
 * to the agent. Any other failure is logged and answered `SESSIONS_067`, so
 * the agent is never left waiting out its timeout.
 */
@Injectable()
export class SessionSpawnProcessor {
  private readonly logger = new Logger(SessionSpawnProcessor.name);

  constructor(
    @Inject(SESSION_SPAWN)
    private readonly spawns: SessionSpawnPort,
  ) {}

  async onSpawn(link: RunnerLink, ask: SessionSpawnMessage): Promise<void> {
    try {
      const { sessionId } = await this.spawns.spawn(link.hostId, ask);
      link.send({ type: 'session.spawned', requestId: ask.requestId, sessionId });
    } catch (error) {
      if (error instanceof AppError) {
        link.send({
          type: 'command.failed',
          commandId: ask.requestId,
          code: error.code,
          detail: (error.detail ?? error.message).slice(0, 500),
        });
        return;
      }
      this.logger.error(
        childNotStartedLog({ hostId: link.hostId }),
        error instanceof Error ? error.stack : String(error),
      );
      link.send({
        type: 'command.failed',
        commandId: ask.requestId,
        code: SessionErrors.CHILD_FAILED.code,
        detail: SessionErrors.CHILD_FAILED.message,
      });
    }
  }
}
