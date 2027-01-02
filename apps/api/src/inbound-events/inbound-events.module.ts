import { Module, type Provider, type Type } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { QueueModule } from '../queue/queue.module';
import type { ExternalEventSourcePort } from './application/external-event-source.port';
import { ExternalEventSourceRegistry } from './application/external-event-source.registry';
import { InboundEventLookupResolver } from './application/inbound-event-lookup.resolver';
import type { WatchedSubjectsPort } from './application/watched-subjects.port';
import { WatchedSubjectsRegistry } from './application/watched-subjects.registry';
import { ProcessInboundDeliveryCommandHandler } from './commands/process-inbound-delivery/process-inbound-delivery.command-handler';
import { ReceiveInboundDeliveryCommandHandler } from './commands/receive-inbound-delivery/receive-inbound-delivery.command-handler';
import { RestageUnprocessedDeliveriesCommandHandler } from './commands/restage-unprocessed-deliveries/restage-unprocessed-deliveries.command-handler';
import { InboundDeliveryOrmEntity } from './database/inbound-delivery.orm-entity';
import { InboundEventMapper } from './database/inbound-event.mapper';
import { InboundEventOrmEntity } from './database/inbound-event.orm-entity';
import { InboundEventRepository } from './database/inbound-event.repository';
import {
  INBOUND_EVENT_LOOKUP,
  INBOUND_EVENT_REPOSITORY,
  WATCHED_SUBJECTS,
} from './inbound-events.di-tokens';
import { InboundEventsProcessor } from './infrastructure/inbound-events.processor';

/**
 * The inbound-events hub: provider-neutral storage, de-duplication,
 * normalization and publication of what external systems tell us.
 *
 * It imports no provider and no consumer. Providers (`github/`, later `slack/`)
 * contribute a source adapter and dispatch `ReceiveInboundDeliveryCommand` from
 * their own verified endpoint; consumers (`automations/`) listen for
 * `ExternalEventReceivedDomainEvent`, read through `INBOUND_EVENT_LOOKUP` and
 * contribute what they watch, which a provider asks of `WATCHED_SUBJECTS`.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([InboundDeliveryOrmEntity, InboundEventOrmEntity]),
    // The inbound-events queue: the processor's sweep and purge, and the
    // outbox relay's deliveries, all go through its single registration.
    QueueModule,
  ],
  providers: [
    ReceiveInboundDeliveryCommandHandler,
    ProcessInboundDeliveryCommandHandler,
    RestageUnprocessedDeliveriesCommandHandler,
    InboundEventMapper,
    ExternalEventSourceRegistry,
    WatchedSubjectsRegistry,
    InboundEventsProcessor,
    { provide: INBOUND_EVENT_REPOSITORY, useClass: InboundEventRepository },
    { provide: INBOUND_EVENT_LOOKUP, useClass: InboundEventLookupResolver },
    { provide: WATCHED_SUBJECTS, useExisting: WatchedSubjectsRegistry },
  ],
  exports: [
    ExternalEventSourceRegistry,
    INBOUND_EVENT_LOOKUP,
    WatchedSubjectsRegistry,
    WATCHED_SUBJECTS,
  ],
})
export class InboundEventsModule {
  /**
   * The providers a module adds to feed the hub:
   *
   * ```ts
   * providers: [...InboundEventsModule.contributeSources([GithubEventSource])]
   * ```
   *
   * Constructed in the contributing module's injector, so the adapter injects that
   * module's own ports without publishing them (as `ProjectsModule.contributeUsage`).
   * Each adapter gets a token named for it so the injector shows which sources exist;
   * the registry refuses a second adapter for a source id at boot.
   */
  static contributeSources(sources: Type<ExternalEventSourcePort>[]): Provider[] {
    return sources.flatMap((source) => [
      source,
      {
        provide: Symbol.for(`EXTERNAL_EVENT_SOURCE:${source.name}`),
        inject: [ExternalEventSourceRegistry, source],
        useFactory: (registry: ExternalEventSourceRegistry, adapter: ExternalEventSourcePort) => {
          registry.registerAll([adapter]);
          return adapter;
        },
      },
    ]);
  }

  /**
   * The providers the module that owns the triggers adds to answer
   * `WATCHED_SUBJECTS`, constructed in its own injector as a source is:
   *
   * ```ts
   * providers: [...InboundEventsModule.contributeWatchedSubjects(AutomationWatchedSubjects)]
   * ```
   */
  static contributeWatchedSubjects(reader: Type<WatchedSubjectsPort>): Provider[] {
    return [
      reader,
      {
        provide: Symbol.for(`WATCHED_SUBJECTS_READER:${reader.name}`),
        inject: [WatchedSubjectsRegistry, reader],
        useFactory: (registry: WatchedSubjectsRegistry, contributed: WatchedSubjectsPort) => {
          registry.register(contributed);
          return contributed;
        },
      },
    ];
  }
}
