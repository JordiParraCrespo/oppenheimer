import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { placesUsageRepositoryFake } from '../../../__tests__/places-ports.spec-support';
import { PlacesUsageResponseMapper } from '../../../dtos/places-usage-response.mapper';
import { FindPlacesUsageQuery } from '../find-places-usage.query';
import { FindPlacesUsageQueryHandler } from '../find-places-usage.query-handler';

/**
 * The usage line under the Google Places key. What breaks these: another
 * workspace's calls, a month cut on UTC instead of Google's Pacific time, or an
 * answer without its reset date or a kind of call.
 */
describe('FindPlacesUsageQueryHandler', () => {
  let handler: FindPlacesUsageQueryHandler;

  beforeEach(() => {
    // Still November where Google bills.
    const clock = new FakeClock(Time.fromDate(new Date('2026-12-01T03:00:00Z')));
    handler = new FindPlacesUsageQueryHandler(
      placesUsageRepositoryFake({
        findMonth: async (organizationId, month) =>
          organizationId === 'org-1' && month === '2026-11-01' ? { text_search_pro: 7 } : {},
      }),
      clock,
    );
  });

  it("answers the caller's workspace for the billing month, whole", async () => {
    const scope = emptyScope(testId('user-1'), testId('org-1'));
    const read = await handler.execute(new FindPlacesUsageQuery(scope));
    expect(new PlacesUsageResponseMapper().toResponse(read)).toEqual({
      month: '2026-11',
      resetsAt: '2026-12-01T08:00:00.000Z',
      skus: [
        { sku: 'text_search_pro', used: 7, free: expect.any(Number) },
        { sku: 'place_details_pro', used: 0, free: expect.any(Number) },
        { sku: 'place_details_enterprise', used: 0, free: expect.any(Number) },
      ],
    });
  });

  it('refuses a caller with no workspace', async () => {
    const scope = emptyScope(testId('user-1'), null);
    await expect(handler.execute(new FindPlacesUsageQuery(scope))).rejects.toMatchObject({
      code: 'TENANT_001',
    });
  });
});
