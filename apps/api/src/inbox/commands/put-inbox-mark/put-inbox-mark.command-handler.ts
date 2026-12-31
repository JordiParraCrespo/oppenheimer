import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import {
  InboxInvalidItemKeyError,
  InboxSnoozeNotInFutureError,
} from '../../application/inbox-errors.factory';
import type { InboxMarkRepositoryPort } from '../../database/inbox-mark.repository.port';
import { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { inboxMarkProblem } from '../../domain/inbox-mark.policy';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { PutInboxMarkCommand } from './put-inbox-mark.command';

/**
 * Marks an occurrence for the caller, replacing what they had on it. Answers
 * the occurrence's key: a
 * mark is read back by it, never by id.
 */
@CommandHandler(PutInboxMarkCommand)
export class PutInboxMarkCommandHandler implements ICommandHandler<PutInboxMarkCommand, string> {
  constructor(
    @Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: PutInboxMarkCommand): Promise<string> {
    const { organizationId, userId, itemKey, mark, until } = command;
    requireOrganization(organizationId);
    const now = this.clock.now().toDate();
    const problem = inboxMarkProblem({ itemKey, mark, until }, now);
    if (problem === 'item_key') {
      throw new InboxInvalidItemKeyError({ detail: `${itemKey} is not an item key` });
    }
    if (problem === 'until_past') {
      throw new InboxSnoozeNotInFutureError({
        detail: `${until?.toISOString()} is not after ${now.toISOString()}`,
      });
    }
    await this.marks.upsert(
      InboxMarkEntity.place({ organizationId, userId, itemKey, mark, until }, now),
    );
    return itemKey;
  }
}
