import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type {
  CalendarEventEdit,
  CalendarEventEntity,
  CalendarEventProps,
} from '../domain/calendar-event.entity';

/** When on its day an event is. */
export type CalendarEventTimes = Pick<CalendarEventProps, 'allDay' | 'startTime' | 'endTime'>;

export interface CalendarEventRepositoryPort {
  /** The events between two days, both included, by day and start. */
  findInRange(
    scope: AccessScope,
    range: { from: string; to: string },
  ): Promise<CalendarEventEntity[]>;

  /** One page of the same window in the same order, and how many events it holds in all. */
  findRangePage(
    scope: AccessScope,
    range: { from: string; to: string },
    page: ListPageRequest,
  ): Promise<ListPage<CalendarEventEntity>>;
  findOneById(scope: AccessScope, id: string): Promise<Option<CalendarEventEntity>>;
  insert(event: CalendarEventEntity): Promise<void>;
  /**
   * Writes the fields `changes` named, as the edited event holds them, and
   * leaves the rest to whoever else is editing. The times are one value: an edit
   * of any of them writes all three, only while the row still has the ones the
   * edit was judged on (`readTimes`). Throws `VersionConflictException`, having
   * written nothing, when it has not or the event is gone.
   */
  saveEdit(
    event: CalendarEventEntity,
    changes: CalendarEventEdit,
    readTimes: CalendarEventTimes,
  ): Promise<void>;
  delete(event: CalendarEventEntity): Promise<void>;
}
