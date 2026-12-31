import { describe, expect, it } from 'vitest';
import { createInboxReportSchema, putInboxMarksSchema } from '../inbox.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

describe('putInboxMarksSchema', () => {
  const itemKeys = ['session:1'];
  const until = '2027-03-01T09:00:00+01:00';

  it('takes a time with a snooze, and with nothing else', () => {
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: 'snoozed', until })).toEqual([]);
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: 'done' })).toEqual([]);
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: null })).toEqual([]);
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: 'snoozed' })).toEqual(['until']);
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: 'done', until })).toEqual(['until']);
    expect(refusedAt(putInboxMarksSchema, { itemKeys, mark: null, until })).toEqual(['until']);
  });
});

describe('a report’s link', () => {
  const link = (value: string) => createInboxReportSchema.safeParse({ title: 'Down', link: value });

  it('is kept as it was written, without the spaces around it', () => {
    expect(link(' HTTPS://Example.com ').data?.link).toBe('HTTPS://Example.com');
  });

  // The console draws it as a link, so a scheme that runs something is refused.
  it.each(['example.com', 'javascript:alert(1)', 'ftp://example.com'])('refuses %j', (value) => {
    expect(link(value).success).toBe(false);
  });
});
