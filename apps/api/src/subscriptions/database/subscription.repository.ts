import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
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

  count(scope: AccessScope): Promise<number> {
    return this.scopedQuery(scope).getCount();
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<SubscriptionEntity>> {
    const record = await this.scopedQuery(scope).andWhere('subscription.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(subscription: SubscriptionEntity): Promise<void> {
    await this.repository.insert(this.mapper.toPersistence(subscription));
  }

  async save(subscription: SubscriptionEntity): Promise<void> {
    const { id, organizationId, createdByUserId, ...fields } =
      this.mapper.toPersistence(subscription);
    await this.repository.update({ id, organizationId }, fields);
  }

  async delete(subscription: SubscriptionEntity): Promise<void> {
    await this.repository.delete({
      id: subscription.id,
      organizationId: subscription.organizationId,
    });
  }
}
