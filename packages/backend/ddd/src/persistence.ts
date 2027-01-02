/**
 * `@oppenheimer/backend-ddd/persistence`: what an adapter writes and reads
 * with: the TypeORM repository base, versioned writes, the constraint a
 * refused write broke, a closed set as SQL, the transactional outbox and keyset
 * paging. It loads TypeORM. The root entrypoint re-exports
 * every name here as the same binding.
 */
export {
  foreignKeyViolationOf,
  isRefusedStatement,
  uniqueViolationOf,
} from './constraint-violation';
export type { PersistenceMapper } from './mapper.interface';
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
export * from './paging';
export { type KeysetOrder, type KeysetPage, keysetAfter, keysetPage } from './paging/keyset';
export {
  claimSend,
  mayHaveGone,
  type SendAccountRef,
  type SendClaim,
  type SendClaimRow,
  type SendClaimStore,
} from './send-claims';
export { sqlList } from './sql-list';
export { type PersistenceTracked, TypeOrmRepositoryBase } from './typeorm-repository.base';
export { retryOnVersionConflict, type Versioned, writeVersioned } from './versioned-write';
