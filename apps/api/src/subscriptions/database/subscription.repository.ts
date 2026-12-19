import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import type { SubscriptionEntity } from '../domain/subscription.entity';
import { SubscriptionMapper } from '../subscription.mapper';
import { SubscriptionResource } from '../subscriptions.resource';
import { SubscriptionOrmEntity } from './subscription.orm-entity';
import type { SubscriptionRepositoryPort } from './subscription.repository.port';

@Injectable()
export class SubscriptionRepository
  extends ScopedRepositoryBase<SubscriptionOrmEntity>
  implements SubscriptionRepositoryPort
{
  protected readonly resource = SubscriptionResource;
  protected readonly alias = 'subscription';

  constructor(
    @InjectRepository(SubscriptionOrmEntity)
    protected readonly repository: Repository<SubscriptionOrmEntity>,
    private readonly mapper: SubscriptionMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findAll(scope: AccessScope): Promise<SubscriptionEntity[]> {
    const records = await this.scopedQuery(scope)
      .orderBy('LOWER(subscription.name)')
      .addOrderBy('subscription.id')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<SubscriptionEntity>> {
    const record = await this.scopedQuery(scope).andWhere('subscription.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insertWithinLimit(subscription: SubscriptionEntity, limit: number): Promise<boolean> {
    const record = this.mapper.toPersistence(subscription);
    const inserted = await this.outbox.transaction(async (manager) => {
      // One add per workspace at a time, so two adds at 99 cannot both pass the cap.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `subscription:${subscription.organizationId}`,
      ]);
      const repository = manager.getRepository(SubscriptionOrmEntity);
      const kept = await repository.count({
        where: { organizationId: subscription.organizationId },
      });
      if (kept >= limit) return false;
      await repository.insert(record);
      await this.outbox.stageEvents(manager, subscription.domainEvents);
      return true;
    });
    if (inserted) subscription.clearEvents();
    return inserted;
  }

  async save(subscription: SubscriptionEntity): Promise<void> {
    const { id, organizationId, createdByUserId, ...fields } =
      this.mapper.toPersistence(subscription);
    await this.outbox.transaction(async (manager) => {
      await manager.getRepository(SubscriptionOrmEntity).update({ id, organizationId }, fields);
      await this.outbox.stageEvents(manager, subscription.domainEvents);
    });
    subscription.clearEvents();
  }

  async delete(subscription: SubscriptionEntity): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      await manager.getRepository(SubscriptionOrmEntity).delete({
        id: subscription.id,
        organizationId: subscription.organizationId,
      });
      await this.outbox.stageEvents(manager, subscription.domainEvents);
    });
    subscription.clearEvents();
  }
}
