import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { InboxMarkEntity } from '../domain/inbox-mark.entity';

export interface InboxMarkRepositoryPort {
  /**
   * Stores the mark on its occurrence, replacing the one the person had there
   * (`UQ_inbox_mark_item`), with its event in the same transaction. Two puts
   * at once both land; the last one is the mark.
   */
  upsert(mark: InboxMarkEntity): Promise<void>;

  /** Stores each mark as `upsert` does, in one statement and one transaction: a failure stores none. */
  upsertAll(marks: readonly InboxMarkEntity[]): Promise<void>;

  /** The person's mark on one occurrence in the workspace. */
  findOne(
    organizationId: OrganizationId,
    userId: UserId,
    itemKey: string,
  ): Promise<Option<InboxMarkEntity>>;

  /**
   * The person's marks in the workspace that still hold at `now` (a snooze
   * whose end has passed does not), the newest changed first, at most `limit`.
   */
  findInForce(
    organizationId: OrganizationId,
    userId: UserId,
    now: Date,
    limit: number,
  ): Promise<InboxMarkEntity[]>;

  /**
   * One page of the same marks, on `(updatedAt, id)`, with how many still hold
   * in all. No cap: the walk reaches the first mark the person ever set.
   */
  findInForcePage(
    organizationId: OrganizationId,
    userId: UserId,
    now: Date,
    page: ListPageRequest,
  ): Promise<ListPage<InboxMarkEntity>>;

  /**
   * The person's marks on these occurrences that still hold at `now`, in no
   * particular order; an occurrence with no mark is not in the answer. Read by
   * `UQ_inbox_mark_item`, so how many marks the person has elsewhere does not
   * matter.
   */
  findByKeys(
    organizationId: OrganizationId,
    userId: UserId,
    itemKeys: readonly string[],
    now: Date,
  ): Promise<InboxMarkEntity[]>;

  /** Removes the mark, with its event; whether there was one to remove. */
  delete(mark: InboxMarkEntity): Promise<boolean>;

  /**
   * Clears the person's marks on these occurrences in one transaction, each
   * with its event; an occurrence with no mark is skipped. How many there were.
   */
  clear(
    organizationId: OrganizationId,
    userId: UserId,
    itemKeys: readonly string[],
  ): Promise<number>;
}
