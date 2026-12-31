import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DomainEvent, OutboxService } from '@oppenheimer/backend-ddd';
import type { SessionId, UserId } from '@oppenheimer/shared';
import { In, type Repository } from 'typeorm';
import { SessionMuteOrmEntity } from './session-mute.orm-entity';
import type { SessionMuteKey, SessionMuteRepositoryPort } from './session-mute.repository.port';

@Injectable()
export class SessionMuteRepository implements SessionMuteRepositoryPort {
  constructor(
    @InjectRepository(SessionMuteOrmEntity)
    private readonly repository: Repository<SessionMuteOrmEntity>,
    private readonly outbox: OutboxService,
  ) {}

  set(key: SessionMuteKey, muted: boolean, changed: DomainEvent): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      // Q2 on PK_session_mute: one row per person and session, so a repeated
      // mute inserts nothing and a repeated unmute deletes nothing.
      const affected = muted
        ? (
            (await manager.query(
              `INSERT INTO "session_mute" ("userId", "sessionId", "organizationId")
               VALUES ($1, $2, $3)
               ON CONFLICT ON CONSTRAINT "PK_session_mute" DO NOTHING
               RETURNING "sessionId"`,
              [key.userId, key.sessionId, key.organizationId],
            )) as unknown[]
          ).length
        : ((
            await manager.delete(SessionMuteOrmEntity, {
              userId: key.userId,
              sessionId: key.sessionId,
            })
          ).affected ?? 0);
      if (affected > 0) await this.outbox.stageEvents(manager, [changed]);
      return affected > 0;
    });
  }

  async mutedAmong(userId: UserId, sessionIds: readonly SessionId[]): Promise<ReadonlySet<string>> {
    if (sessionIds.length === 0) return new Set();
    // Q1 on PK_session_mute.
    const rows = await this.repository.find({
      select: { sessionId: true },
      where: { userId, sessionId: In([...sessionIds]) },
    });
    return new Set(rows.map((row) => row.sessionId));
  }
}
