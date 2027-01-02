/**
 * `@oppenheimer/backend-ddd/domain`: the building blocks a domain layer
 * extends. It loads nothing but Node's own modules, so neither TypeORM nor
 * Nest comes with `Entity` or `ValueObject`. The root entrypoint re-exports
 * every name here as the same binding.
 */
export { AggregateRoot } from './aggregate-root.base';
export {
  CommandBase,
  type CommandMetadata,
  type CommandProps,
} from './command.base';
export { describeError } from './describe-error';
export {
  DomainEvent,
  type DomainEventMetadata,
  type DomainEventProps,
} from './domain-event.base';
export {
  type AggregateID,
  type BaseEntityProps,
  type CreateEntityProps,
  Entity,
} from './entity.base';
export {
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  ArgumentOutOfRangeException,
  ConflictException,
  type ErrorDefinition,
  ExceptionBase,
  NotFoundException,
  PayloadTooLargeException,
  VersionConflictException,
} from './exceptions';
export {
  boundLogText,
  LOGGED_STACK_MAX,
  type LogTextSource,
  loggedError,
  loggedStack,
  rootCauseOf,
} from './logged-error';
export type { Mapper, ResponseMapper } from './mapper.interface';
export { newId } from './new-id';
export { QueryBase } from './query.base';
export { Paginated, type RepositoryPort } from './repository.port';
export { RequestContextService } from './request-context.service';
export { generateShareSlug } from './share-slug';
export {
  type DomainPrimitive,
  type Primitives,
  ValueObject,
} from './value-object.base';
export {
  type CreateVersionedEntityProps,
  VersionedAggregateRoot,
} from './versioned-aggregate-root.base';
