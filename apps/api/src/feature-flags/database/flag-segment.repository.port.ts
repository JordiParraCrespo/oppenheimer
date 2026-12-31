import type { Option } from 'oxide.ts';
import type { EntityManager } from 'typeorm';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { FlagSegmentEntity } from '../domain/flag-segment.entity';

export interface FlagSegmentRepositoryPort {
  /** With `manager`, reads on that transaction (see `FeatureFlagRepositoryPort.serialized`). */
  findOneByKey(key: string, manager?: EntityManager): Promise<Option<FlagSegmentEntity>>;
  /** See `FeatureFlagRepositoryPort.findAll`. */
  findAll(manager?: EntityManager): Promise<FlagSegmentEntity[]>;
  /** One page of the segments by key, and how many there are in all. */
  findPage(page: ListPageRequest): Promise<ListPage<FlagSegmentEntity>>;
  /**
   * Writes the whole row and stages its events on `manager`, the transaction
   * `FeatureFlagRepositoryPort.serialized` hands over: the segment was read
   * under the same lock, so the copy is the row as it is.
   */
  save(entity: FlagSegmentEntity, manager: EntityManager): Promise<FlagSegmentEntity>;
  /** Deletes the row and stages its events on `manager`, as `save` writes. */
  delete(entity: FlagSegmentEntity, manager: EntityManager): Promise<boolean>;
  /** See `FeatureFlagRepositoryPort.fingerprint`. */
  fingerprint(): Promise<string>;
}
