import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { MailWatchState } from '../domain/mail-track.types';
import { MailWatchStateMapper } from '../mail-watch-state.mapper';
import { MailWatchStateOrmEntity } from './mail-watch-state.orm-entity';
import type { MailWatchStateRepositoryPort } from './mail-watch-state.repository.port';

@Injectable()
export class MailWatchStateRepository implements MailWatchStateRepositoryPort {
  constructor(
    @InjectRepository(MailWatchStateOrmEntity)
    private readonly repository: Repository<MailWatchStateOrmEntity>,
    private readonly mapper: MailWatchStateMapper,
  ) {}

  async findMany(triggerIds: readonly string[]): Promise<MailWatchState[]> {
    if (triggerIds.length === 0) return [];
    const records = await this.repository.findBy({ triggerId: In([...triggerIds]) });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async write(state: MailWatchState): Promise<boolean> {
    const items = this.mapper.toItemRecords(state.items);
    if (state.version === 0) {
      // Only for a trigger still there: one deleted since the poll read it has nothing to keep.
      const inserted: unknown[] = await this.repository.manager.query(
        `INSERT INTO "mail_watch_state" ("triggerId", "organizationId", "historyId", "items")
         SELECT $1, $2, $3, $4::jsonb
          WHERE EXISTS (
            SELECT 1 FROM "automation_trigger" WHERE "id" = $1 AND "organizationId" = $2
          )
         ON CONFLICT ("triggerId") DO NOTHING
         RETURNING "triggerId"`,
        [state.triggerId, state.organizationId, state.historyId, JSON.stringify(items)],
      );
      return inserted.length === 1;
    }
    const result = await this.repository.update(
      { triggerId: state.triggerId, organizationId: state.organizationId, version: state.version },
      { historyId: state.historyId, items, version: state.version + 1 },
    );
    return result.affected === 1;
  }
}
