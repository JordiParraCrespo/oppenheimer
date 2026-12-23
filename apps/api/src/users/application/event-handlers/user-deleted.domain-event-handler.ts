import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UserDeletedDomainEvent } from '../../domain/events/user-deleted.domain-event';
import { userDeletedLog } from '../user-deletion-log.factory';

/**
 * Only logs: what goes with the account is erased by `DeleteUserCommandHandler`
 * (`AccountErasureRegistry`, then the user row's cascade) before this runs.
 */
@Injectable()
export class UserDeletedDomainEventHandler {
  private readonly logger = new Logger(UserDeletedDomainEventHandler.name);

  // `suppressErrors: true`: a lost log line is owed to nobody.
  @OnEvent(UserDeletedDomainEvent.name, { suppressErrors: true })
  handle(event: UserDeletedDomainEvent): void {
    this.logger.log(userDeletedLog({ userId: event.aggregateId }));
  }
}
