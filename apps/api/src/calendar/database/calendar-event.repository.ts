import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { type KeysetOrder, VersionConflictException } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { IsNull, Repository } from 'typeorm';
import { type ListPage, type ListPageRequest, readListPage } from '../../config/list-page';
import { CalendarResource } from '../calendar.resource';
import { CalendarEventMapper } from '../calendar-event.mapper';
import type { CalendarEventEdit, CalendarEventEntity } from '../domain/calendar-event.entity';
import { CalendarEventOrmEntity } from './calendar-event.orm-entity';
import type {
  CalendarEventRepositoryPort,
  CalendarEventTimes,
} from './calendar-event.repository.port';

/**
 * By day, all-day events first, then by start: the day and the start as one
 * text (`2026-12-22 09:30`, `2026-12-22 ` for a whole day), compared byte by
 * byte so the database's collation has no say in it.
 */
const AGENDA_ORDER: KeysetOrder = {
  key: `(to_char("event"."date", 'YYYY-MM-DD') || ' ' || coalesce("event"."startTime", '')) COLLATE "C"`,
  keyType: 'text',
  id: '"event"."id"',
  idType: 'uuid',
  direction: 'ASC',
};

@Injectable()
export class CalendarEventRepository
  extends ScopedRepositoryBase<CalendarEventOrmEntity>
  implements CalendarEventRepositoryPort
{
  protected readonly resource = CalendarResource;
  protected readonly alias = 'event';

  constructor(
    @InjectRepository(CalendarEventOrmEntity)
    protected readonly repository: Repository<CalendarEventOrmEntity>,
    private readonly mapper: CalendarEventMapper,
  ) {
    super();
  }

  async findInRange(
    scope: AccessScope,
    range: { from: string; to: string },
  ): Promise<CalendarEventEntity[]> {
    const records = await this.scopedQuery(scope)
      .andWhere('event.date BETWEEN :from AND :to', range)
      .orderBy('event.date')
      .addOrderBy('event.startTime', 'ASC', 'NULLS FIRST')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  findRangePage(
    scope: AccessScope,
    range: { from: string; to: string },
    page: ListPageRequest,
  ): Promise<ListPage<CalendarEventEntity>> {
    // IDX_calendar_event_date narrows to the window, which is then sorted.
    const query = this.scopedQuery(scope).andWhere('event.date BETWEEN :from AND :to', range);
    return readListPage(query, AGENDA_ORDER, page, (record) => this.mapper.toDomain(record));
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<CalendarEventEntity>> {
    const record = await this.scopedQuery(scope).andWhere('event.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(event: CalendarEventEntity): Promise<void> {
    await this.repository.insert(this.mapper.toPersistence(event));
  }

  async saveEdit(
    event: CalendarEventEntity,
    changes: CalendarEventEdit,
    readTimes: CalendarEventTimes,
  ): Promise<void> {
    const record = this.mapper.toPersistence(event);
    const { id, organizationId, allDay, startTime, endTime } = record;
    const edited: Partial<CalendarEventOrmEntity> = { updatedAt: event.updatedAt };
    if (changes.title !== undefined) edited.title = record.title;
    if (changes.notes !== undefined) edited.notes = record.notes;
    if (changes.date !== undefined) edited.date = record.date;
    if (changes.busy !== undefined) edited.busy = record.busy;
    const movesTimes = [changes.allDay, changes.startTime, changes.endTime].some(
      (change) => change !== undefined,
    );
    if (movesTimes) Object.assign(edited, { allDay, startTime, endTime });

    const result = await this.repository.update(
      {
        id,
        organizationId,
        ...(movesTimes && {
          allDay: readTimes.allDay,
          startTime: readTimes.startTime ?? IsNull(),
          endTime: readTimes.endTime ?? IsNull(),
        }),
      },
      edited,
    );
    if (result.affected !== 1) {
      throw new VersionConflictException(`${id} changed since it was read; nothing was written`);
    }
  }

  async delete(event: CalendarEventEntity): Promise<void> {
    await this.repository.delete({ id: event.id, organizationId: event.organizationId });
  }
}
