import { describe, expect, it } from 'vitest';
import {
  CALENDAR_EVENT_NOTES_MAX,
  CALENDAR_EVENT_TITLE_MAX,
  connectGoogleCalendarSchema,
  createCalendarEventSchema,
  updateCalendarEventSchema,
} from '../calendar.schema.js';
import { heldAt, letters, limitsHeldBy, refusedAt } from './refused-at.spec-support.js';

/** An event is a whole day, or a start and a later end on it; anything between is refused at its end. */
describe('createCalendarEventSchema', () => {
  const event = { title: 'Dentist', date: '2027-03-01' };

  it.each([
    { allDay: true },
    { allDay: true, startTime: null, endTime: null },
    { allDay: false, startTime: '09:00', endTime: '09:01' },
  ])('takes %j', (times) => {
    expect(refusedAt(createCalendarEventSchema, { ...event, ...times })).toEqual([]);
  });

  it.each([
    { allDay: true, startTime: '09:00' },
    { allDay: true, endTime: '09:00' },
    { allDay: false },
    { allDay: false, startTime: '09:00' },
    { allDay: false, endTime: '09:00' },
    { allDay: false, startTime: '09:00', endTime: '09:00' },
    { allDay: false, startTime: '09:00', endTime: '08:59' },
  ])('refuses %j', (times) => {
    expect(refusedAt(createCalendarEventSchema, { ...event, ...times })).toEqual(['endTime']);
  });
});

it.each([
  ['made', createCalendarEventSchema],
  ['changed', updateCalendarEventSchema],
])('holds an event that is %s to its title and its notes', (_, schema) => {
  expect(
    limitsHeldBy(schema, (over) => ({
      title: letters(CALENDAR_EVENT_TITLE_MAX + over),
      notes: letters(CALENDAR_EVENT_NOTES_MAX + over),
      date: '2027-03-01',
      allDay: true,
    })),
  ).toEqual(heldAt('title', 'notes'));
});

it('holds what Google’s redirect carries to its limits', () => {
  expect(
    limitsHeldBy(connectGoogleCalendarSchema, (over) => ({
      code: letters(2048 + over),
      state: letters(256 + over),
    })),
  ).toEqual(heldAt('code', 'state'));
});
