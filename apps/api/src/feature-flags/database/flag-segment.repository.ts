import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type KeysetOrder, OutboxService } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import type { EntityManager, Repository } from 'typeorm';
import { type ListPage, type ListPageRequest, readListPage } from '../../config/list-page';
import type { FlagSegmentEntity } from '../domain/flag-segment.entity';
import { FlagSegmentMapper } from './flag-segment.mapper';
import { FlagSegmentOrmEntity } from './flag-segment.orm-entity';
import type { FlagSegmentRepositoryPort } from './flag-segment.repository.port';

/** By key, which `feature_flag_segment` holds once each. */
const SEGMENTS_ORDER: KeysetOrder = {
  key: '"segment"."key"',
  keyType: 'text',
  id: '"segment"."id"',
  idType: 'uuid',
  direction: 'ASC',
};

@Injectable()
export class FlagSegmentRepository implements FlagSegmentRepositoryPort {
  constructor(
    @InjectRepository(FlagSegmentOrmEntity)
    private readonly repository: Repository<FlagSegmentOrmEntity>,
    private readonly mapper: FlagSegmentMapper,
    private readonly outbox: OutboxService,
  ) {}

  async findOneByKey(key: string, manager?: EntityManager): Promise<Option<FlagSegmentEntity>> {
    const record = await this.on(manager).findOneBy({ key });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findAll(manager?: EntityManager): Promise<FlagSegmentEntity[]> {
    const records = await this.on(manager).find({ order: { key: 'ASC' } });
    return records.map((record) => this.mapper.toDomain(record));
  }

  findPage(page: ListPageRequest): Promise<ListPage<FlagSegmentEntity>> {
    const query = this.repository.createQueryBuilder('segment');
    return readListPage(query, SEGMENTS_ORDER, page, (record) => this.mapper.toDomain(record));
  }

  async save(entity: FlagSegmentEntity, manager: EntityManager): Promise<FlagSegmentEntity> {
    const record = await manager
      .getRepository(FlagSegmentOrmEntity)
      .save(this.mapper.toPersistence(entity));
    // Not cleared, for the reason `delete` gives.
    await this.outbox.stageEvents(manager, entity.domainEvents);
    return this.mapper.toDomain(record);
  }

  async delete(entity: FlagSegmentEntity, manager: EntityManager): Promise<boolean> {
    const result = await manager.getRepository(FlagSegmentOrmEntity).delete({ id: entity.id });
    // Events commit or roll back with the caller's transaction. The caller
    // discards the aggregate afterwards, so they are not cleared here.
    await this.outbox.stageEvents(manager, entity.domainEvents);
    return (result.affected ?? 0) > 0;
  }

  private on(manager?: EntityManager): Repository<FlagSegmentOrmEntity> {
    return manager ? manager.getRepository(FlagSegmentOrmEntity) : this.repository;
  }

  async fingerprint(): Promise<string> {
    // The same digest as `FeatureFlagRepository.fingerprint`.
    const [row] = await this.repository.query(
      `SELECT count(*)::text || ':' || coalesce(md5(string_agg(to_jsonb(t)::text, ',' ORDER BY t.key)), '') AS digest FROM feature_flag_segment t`,
    );
    return (row as { digest: string } | undefined)?.digest ?? '';
  }
}
