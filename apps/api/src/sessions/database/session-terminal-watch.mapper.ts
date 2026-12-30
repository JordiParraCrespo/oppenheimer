import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { SessionTerminalWatchEntity } from '../domain/terminal/session-terminal-watch.entity';
import { SessionTerminalWatchOrmEntity } from './session-terminal-watch.orm-entity';

/** A terminal watch between its domain and persistence shapes. */
@Injectable()
export class SessionTerminalWatchMapper
  implements PersistenceMapper<SessionTerminalWatchEntity, SessionTerminalWatchOrmEntity>
{
  toPersistence(entity: SessionTerminalWatchEntity): SessionTerminalWatchOrmEntity {
    const record = new SessionTerminalWatchOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.sessionId = entity.sessionId;
    record.pattern = entity.pattern;
    record.matches = entity.matches;
    return record;
  }

  toDomain(record: SessionTerminalWatchOrmEntity): SessionTerminalWatchEntity {
    return SessionTerminalWatchEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        sessionId: record.sessionId,
        pattern: record.pattern,
        matches: record.matches,
      },
    });
  }
}
