import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { apiTokenRepositoryFake } from '../../../__tests__/api-tokens-ports.spec-support';
import { FindApiTokensPageQuery } from '../find-api-tokens-page.query';
import { FindApiTokensPageQueryHandler } from '../find-api-tokens-page.query-handler';

const now = Time.fromDate(new Date('2026-03-03T10:00:00Z'));

/** Which state a token is in is asked as of the injected clock; the rows are `api-tokens.integration.spec.ts`. */
describe('FindApiTokensPageQueryHandler', () => {
  it('pages the caller’s own tokens of a state as they stand now', async () => {
    const apiTokens = apiTokenRepositoryFake({
      findPageForUser: async () => ({ items: [], total: 0, next: null }),
    });

    await new FindApiTokensPageQueryHandler(apiTokens, new FakeClock(now)).execute(
      new FindApiTokensPageQuery({
        userId: testId('user-1'),
        state: 'usable',
        page: { limit: 20 },
      }),
    );

    expect(apiTokens.findPageForUser).toHaveBeenCalledWith(
      'user-1',
      { state: 'usable', now: now.toDate() },
      expect.anything(),
    );
  });
});
