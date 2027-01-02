import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { PlacesUsage } from '@oppenheimer/shared';
import type { PlacesUsageRepositoryPort } from '../../database/places-usage.repository.port';
import { placesBillingMonthOf, placesUsageOf } from '../../domain/places-usage.policy';
import { PLACES_USAGE_REPOSITORY } from '../../places.di-tokens';
import { FindPlacesUsageQuery } from './find-places-usage.query';

/**
 * The workspace's Google Places calls this billing month, each kind beside
 * the free calls Oppenheimer keeps it within (`GET /places-usage`).
 */
@QueryHandler(FindPlacesUsageQuery)
export class FindPlacesUsageQueryHandler
  implements IQueryHandler<FindPlacesUsageQuery, PlacesUsage>
{
  constructor(
    @Inject(PLACES_USAGE_REPOSITORY) private readonly usage: PlacesUsageRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope }: FindPlacesUsageQuery): Promise<PlacesUsage> {
    const organizationId = scope.organizationId;
    requireOrganization(organizationId);
    const billing = placesBillingMonthOf(this.clock.now().toDate());
    return placesUsageOf(billing, await this.usage.findMonth(organizationId, billing.firstDay));
  }
}
