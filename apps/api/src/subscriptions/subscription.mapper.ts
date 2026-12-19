import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import type { Mapper } from '@oppenheimer/backend-ddd';
import type { SubscriptionCycle } from '@oppenheimer/shared';
import { SubscriptionOrmEntity } from './database/subscription.orm-entity';
import { SubscriptionEntity } from './domain/subscription.entity';
import { SubscriptionResponseDto } from './dtos/subscription.response.dto';

@Injectable()
export class SubscriptionMapper
  implements Mapper<SubscriptionEntity, SubscriptionOrmEntity, SubscriptionResponseDto>
{
  toPersistence(entity: SubscriptionEntity): SubscriptionOrmEntity {
    const record = new SubscriptionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    // Postgres refuses a NUL in text.
    record.name = storableText(entity.name);
    record.priceCents = entity.priceCents;
    record.currency = entity.currency;
    record.cycle = entity.cycle;
    record.startedOn = entity.startedOn;
    record.endsOn = entity.endsOn;
    record.createdByUserId = entity.createdByUserId;
    return record;
  }

  toDomain(record: SubscriptionOrmEntity): SubscriptionEntity {
    return SubscriptionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        name: record.name,
        priceCents: record.priceCents,
        currency: record.currency,
        cycle: record.cycle as SubscriptionCycle,
        startedOn: record.startedOn,
        endsOn: record.endsOn ?? null,
        createdByUserId: record.createdByUserId ?? null,
      },
    });
  }

  toResponse(entity: SubscriptionEntity): SubscriptionResponseDto {
    const dto = new SubscriptionResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.priceCents = entity.priceCents;
    dto.currency = entity.currency;
    dto.cycle = entity.cycle;
    dto.startedOn = entity.startedOn;
    dto.endsOn = entity.endsOn;
    return dto;
  }
}
