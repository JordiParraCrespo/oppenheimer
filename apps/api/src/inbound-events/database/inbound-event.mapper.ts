import { Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import { isExternalTriggerSource, TRIGGER_SUBJECT_KINDS } from '@oppenheimer/shared/automations';
import type {
  ExternalEvent,
  ExternalEventContext,
  InboundDelivery,
  StoredExternalEvent,
} from '../domain/external-event.types';
import type { InboundDeliveryOrmEntity } from './inbound-delivery.orm-entity';
import type { InboundEventOrmEntity } from './inbound-event.orm-entity';

/** The `inbound_event` columns a stored event is written with, in order. */
export const INBOUND_EVENT_INSERT_COLUMNS = [
  'organizationId',
  'inboundDeliveryId',
  'source',
  'externalId',
  'eventType',
  'subjectKind',
  'subjectRef',
  'actorLogin',
  'actorIsOwnApp',
  'attributes',
  'context',
  'schemaVersion',
  'occurredAt',
  'actorId',
] as const;

@Injectable()
export class InboundEventMapper {
  deliveryToDomain(record: InboundDeliveryOrmEntity): InboundDelivery {
    if (!isExternalTriggerSource(record.source)) {
      // allow(plain-error): CHK_inbound_delivery_source stores no source the catalog does not list
      throw new Error(`Delivery ${record.id} names an unknown source ${record.source}`);
    }
    return {
      id: record.id,
      source: record.source,
      deliveryId: record.deliveryId,
      eventName: record.eventName,
      payload: record.payload,
      receivedAt: new Date(record.receivedAt),
    };
  }

  /** One event's values for one workspace, in `INBOUND_EVENT_INSERT_COLUMNS` order. */
  eventToInsertValues(
    organizationId: OrganizationId,
    inboundDeliveryId: string,
    event: ExternalEvent,
  ): unknown[] {
    return [
      organizationId,
      inboundDeliveryId,
      event.source,
      event.externalId,
      event.type,
      event.subject.kind,
      event.subject.ref,
      event.actor.login,
      event.actor.isOwnApp,
      event.attributes,
      { ...event.context, subjectName: event.subject.name },
      event.schemaVersion,
      event.occurredAt,
      event.actor.id ?? null,
    ];
  }

  eventToDomain(record: InboundEventOrmEntity): StoredExternalEvent {
    if (!isExternalTriggerSource(record.source)) {
      // allow(plain-error): CHK_inbound_event_source stores no source the catalog does not list
      throw new Error(`Event ${record.id} names an unknown source ${record.source}`);
    }
    const subjectName = record.context?.subjectName;
    return {
      id: record.id,
      organizationId: record.organizationId,
      source: record.source,
      type: record.eventType,
      externalId: record.externalId,
      subject: {
        kind: TRIGGER_SUBJECT_KINDS[record.source],
        ref: record.subjectRef,
        name: typeof subjectName === 'string' ? subjectName : record.subjectRef,
      },
      actor: { login: record.actorLogin, isOwnApp: record.actorIsOwnApp, id: record.actorId },
      attributes: record.attributes as StoredExternalEvent['attributes'],
      context: record.context as ExternalEventContext,
      occurredAt: new Date(record.occurredAt),
      receivedAt: new Date(record.receivedAt),
      schemaVersion: record.schemaVersion,
    };
  }
}
