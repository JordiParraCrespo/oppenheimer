import { describe, expect, it } from 'vitest';
import { createCalendarEventSchema } from '../calendar.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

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
