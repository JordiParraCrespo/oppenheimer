/**
 * Proves the calendar's aggregates, now built on `@oppenheimer/backend-ddd/domain`,
 * are the very classes the ddd root exports, and so are the errors they throw:
 * `instanceof` and the exception filter's mapping hold whichever entrypoint
 * the rest of the module imports from. That the domain loads that entrypoint
 * and not the root is `domain-loads-ddd-domain` in
 * `.dependency-cruiser.cjs`, proved by `src/__tests__/domain-ddd-entrypoint.spec.ts`.
 */
import * as dddRoot from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { CalendarConnectionEntity } from '../domain/calendar-connection.entity';
import { CalendarEventEntity } from '../domain/calendar-event.entity';

const EVENT: Parameters<typeof CalendarEventEntity.createNew>[0] = {
  organizationId: testId('org-1'),
  title: 'Dentist',
  notes: '',
  date: '2030-03-30',
  allDay: false,
  startTime: '09:00',
  endTime: '10:00',
  busy: true,
  createdByUserId: testId('user-1'),
};

const CONNECTION: Parameters<typeof CalendarConnectionEntity.connect>[0] = {
  organizationId: testId('org-1'),
  userId: testId('user-1'),
  accountEmail: 'a@example.com',
  accountSubject: 'sub-1',
  colorIndex: 0,
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
};

describe('the calendar domain on backend-ddd/domain', () => {
  it('builds aggregates that are the ddd root’s own AggregateRoot', () => {
    const event = CalendarEventEntity.createNew({ ...EVENT });
    const connection = CalendarConnectionEntity.connect({ ...CONNECTION });
    expect(event).toBeInstanceOf(dddRoot.AggregateRoot);
    expect(event).toBeInstanceOf(dddRoot.Entity);
    expect(connection).toBeInstanceOf(dddRoot.AggregateRoot);
  });

  it('throws the exception classes the ddd root exports', () => {
    expect(() => CalendarEventEntity.createNew({ ...EVENT, endTime: '08:00' })).toThrow(
      dddRoot.ArgumentInvalidException,
    );
    expect(() => CalendarConnectionEntity.connect({ ...CONNECTION, colorIndex: 99 })).toThrow(
      dddRoot.ArgumentOutOfRangeException,
    );
  });
});
