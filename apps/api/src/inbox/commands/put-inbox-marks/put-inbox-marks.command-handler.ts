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
import { inboxMarkProblem, isInboxItemKey } from '../../domain/inbox-mark.policy';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { PutInboxMarksCommand } from './put-inbox-marks.command';

/**
 * A bulk action from the Inbox: the same mark on every occurrence of a selection, or each one's
 * mark cleared. Every key and the snooze's end are checked before anything is
 * written, and the marks are written in one transaction, so a selection is
 * never left half marked; each mark carries its own event, as a single put or
 * delete would.
 */
@CommandHandler(PutInboxMarksCommand)
export class PutInboxMarksCommandHandler implements ICommandHandler<PutInboxMarksCommand, void> {
  constructor(
    @Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: PutInboxMarksCommand): Promise<void> {
    const { organizationId, userId, itemKeys, mark, until } = command;
    requireOrganization(organizationId);
    const now = this.clock.now().toDate();
    for (const itemKey of itemKeys) {
      if (!isInboxItemKey(itemKey)) {
        throw new InboxInvalidItemKeyError({
          detail: `${itemKey} is not an item key`,
        });
      }
      if (mark !== null && inboxMarkProblem({ itemKey, mark, until }, now) === 'until_past') {
        throw new InboxSnoozeNotInFutureError({
          detail: `${until?.toISOString()} is not after ${now.toISOString()}`,
        });
      }
    }

    // In one order, so two overlapping batches lock their rows alike.
    const keys = [...new Set(itemKeys)].sort();
    if (mark === null) {
      await this.marks.clear(organizationId, userId, keys);
      return;
    }
    await this.marks.upsertAll(
      keys.map((itemKey) =>
        InboxMarkEntity.place({ organizationId, userId, itemKey, mark, until }, now),
      ),
    );
  }
}
