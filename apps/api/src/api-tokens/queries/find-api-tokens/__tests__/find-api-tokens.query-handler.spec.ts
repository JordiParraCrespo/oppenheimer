import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { apiTokenRepositoryFake } from '../../../__tests__/api-tokens-ports.spec-support';
import { FindApiTokensQuery } from '../find-api-tokens.query';
import { FindApiTokensQueryHandler } from '../find-api-tokens.query-handler';

const now = Time.fromDate(new Date('2026-03-03T10:00:00Z'));

/** Which tokens still work is asked as of the injected clock; the rows are `api-tokens.integration.spec.ts`. */
describe('FindApiTokensQueryHandler', () => {
  it('lists the caller’s own tokens as they stand now', async () => {
    const apiTokens = apiTokenRepositoryFake({ findByUserId: async () => [] });

    await new FindApiTokensQueryHandler(apiTokens, new FakeClock(now)).execute(
      new FindApiTokensQuery({ userId: testId('user-1') }),
    );

    expect(apiTokens.findByUserId).toHaveBeenCalledWith('user-1', now.toDate());
  });
});
