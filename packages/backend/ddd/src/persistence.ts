/**
 * `@oppenheimer/backend-ddd/persistence`: what an adapter writes and reads
 * with: the TypeORM repository base, versioned writes, the transactional
 * outbox and keyset paging. It loads TypeORM. The root entrypoint re-exports
 * every name here as the same binding.
 */
export {
  type ClaimOptions,
  type EventfulAggregate,
  type OutboxBacklog,
  OutboxService,
  type OutboxServiceOptions,
  type StageJobParams,
} from './outbox/outbox.service';
export {
  type OutboxChannel,
  type OutboxMessageRecord,
  OutboxMessageSchema,
  type OutboxMessageStatus,
  TIMESTAMP_COLUMN_TYPE,
} from './outbox/outbox-message';
export {
  type OutboxPublisher,
  OutboxRelay,
  type OutboxRelayOptions,
} from './outbox/outbox-relay';
export { CursorCodec } from './paging/cursor-codec';
export {
  isPrintedTimestamptz,
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
} from './paging/keyset';
export {
  type KeysetCursorOptions,
  type KeysetCursorPolicy,
  keysetCursorOf,
  type ListCursorPolicy,
  listCursorOf,
} from './paging/keyset-cursor';
export { type PersistenceTracked, TypeOrmRepositoryBase } from './typeorm-repository.base';
export { retryOnVersionConflict, type Versioned, writeVersioned } from './versioned-write';
