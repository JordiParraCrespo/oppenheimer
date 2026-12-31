import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { FindInboxMarksQuery } from '../queries/find-inbox-marks/find-inbox-marks.query';
import { FindInboxMarksQueryHandler } from '../queries/find-inbox-marks/find-inbox-marks.query-handler';
import { FindInboxMarksPageQuery } from '../queries/find-inbox-marks-page/find-inbox-marks-page.query';
import { FindInboxMarksPageQueryHandler } from '../queries/find-inbox-marks-page/find-inbox-marks-page.query-handler';
import { LookupInboxMarksQuery } from '../queries/lookup-inbox-marks/lookup-inbox-marks.query';
import { LookupInboxMarksQueryHandler } from '../queries/lookup-inbox-marks/lookup-inbox-marks.query-handler';
import { inboxMarkRepositoryFake } from './inbox-ports.spec-support';

const NOW = new Date('2026-12-01T10:00:00Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * Whether a snooze still holds is asked as of the injected clock by each of the
 * three reads, or an item would be back in one list and hidden in another. What
 * the rows answer is `inbox.integration.spec.ts`.
 */
describe('the reads of the marks that still hold', () => {
  it('lists them as of now', async () => {
    const marks = inboxMarkRepositoryFake({ findInForce: async () => [] });
    await new FindInboxMarksQueryHandler(marks, clock).execute(
      new FindInboxMarksQuery(testId('org-1'), testId('user-1')),
    );
    expect(marks.findInForce).toHaveBeenCalledWith('org-1', 'user-1', NOW, expect.any(Number));
  });

  it('pages through them as of now', async () => {
    const page = { items: [], total: 0, next: null };
    const marks = inboxMarkRepositoryFake({ findInForcePage: async () => page });
    await new FindInboxMarksPageQueryHandler(marks, clock).execute(
      new FindInboxMarksPageQuery({
        organizationId: testId('org-1'),
        userId: testId('user-1'),
        page: { limit: 20 },
      }),
    );
    expect(marks.findInForcePage).toHaveBeenCalledWith('org-1', 'user-1', NOW, expect.anything());
  });

  it('looks them up by key as of now', async () => {
    const marks = inboxMarkRepositoryFake({ findByKeys: async () => [] });
    await new LookupInboxMarksQueryHandler(marks, clock).execute(
      new LookupInboxMarksQuery(testId('org-1'), testId('user-1'), ['run:r-1']),
    );
    expect(marks.findByKeys).toHaveBeenCalledWith('org-1', 'user-1', ['run:r-1'], NOW);
  });
});
