import { describe, expect, it } from 'vitest';
import {
  answerInboxReportSchema,
  createInboxReportSchema,
  INBOX_MARKS_BATCH_MAX,
  INBOX_MARKS_LOOKUP_MAX,
  INBOX_REPORT_ANSWER_MAX,
  INBOX_REPORT_BODY_MAX,
  INBOX_REPORT_LINK_MAX,
  INBOX_REPORT_SOURCE_MAX,
  INBOX_REPORT_TITLE_MAX,
  lookupInboxMarksSchema,
  putInboxMarksSchema,
} from '../inbox.schema.js';
import { heldAt, letters, limitsHeldBy, listOf, refusedAt } from './refused-at.spec-support.js';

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

describe('the Inbox’s limits', () => {
  it('hold a report and its answer to their lengths', () => {
    const site = 'https://example.com/';
    expect(
      limitsHeldBy(createInboxReportSchema, (over) => ({
        title: letters(INBOX_REPORT_TITLE_MAX + over),
        body: letters(INBOX_REPORT_BODY_MAX + over),
        source: letters(INBOX_REPORT_SOURCE_MAX + over),
        link: site + letters(INBOX_REPORT_LINK_MAX - site.length + over),
      })),
    ).toEqual(heldAt('title', 'body', 'source', 'link'));
    expect(
      limitsHeldBy(answerInboxReportSchema, (over) => ({
        text: letters(INBOX_REPORT_ANSWER_MAX + over),
      })),
    ).toEqual(heldAt('text'));
  });

  it('hold a read and a write of marks to their items', () => {
    const items = (length: number) => listOf(length, (at) => `session:${at}`);
    expect(
      limitsHeldBy(lookupInboxMarksSchema, (over) => ({
        itemKeys: items(INBOX_MARKS_LOOKUP_MAX + over),
      })),
    ).toEqual(heldAt('itemKeys'));
    expect(
      limitsHeldBy(putInboxMarksSchema, (over) => ({
        itemKeys: items(INBOX_MARKS_BATCH_MAX + over),
        mark: 'done',
      })),
    ).toEqual(heldAt('itemKeys'));
  });
});
