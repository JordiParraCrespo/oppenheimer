import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import type { InboundEventRepositoryPort } from '../../database/inbound-event.repository.port';
import { INBOUND_EVENT_REPOSITORY } from '../../inbound-events.di-tokens';
import { RestageUnprocessedDeliveriesCommand } from './restage-unprocessed-deliveries.command';

/** A delivery unprocessed this long has outlived its job's retries. */
const STALE_AFTER = Duration.minutes(15);
/** Past this it is not going to process; it is marked failed for a replay. */
const ABANDON_AFTER = Duration.days(1);
const SWEEP_BATCH = 500;

/** What one sweep did. */
export interface RestagedDeliveries {
  restaged: number;
  abandoned: number;
}

/** The hub's sweep: a delivery its job left behind is staged again, or given up on after a day. */
@CommandHandler(RestageUnprocessedDeliveriesCommand)
export class RestageUnprocessedDeliveriesCommandHandler
  implements ICommandHandler<RestageUnprocessedDeliveriesCommand, RestagedDeliveries>
{
  constructor(
    @Inject(INBOUND_EVENT_REPOSITORY)
    private readonly store: InboundEventRepositoryPort,
  ) {}

  execute({ now }: RestageUnprocessedDeliveriesCommand): Promise<RestagedDeliveries> {
    const swept = Time.fromDate(now);
    return this.store.restageUnprocessed(
      swept.subtract(STALE_AFTER).toDate(),
      swept.subtract(ABANDON_AFTER).toDate(),
      SWEEP_BATCH,
    );
  }
}
