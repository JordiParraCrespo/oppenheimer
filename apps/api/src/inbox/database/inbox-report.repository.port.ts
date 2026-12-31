import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { InboxReportStatus, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { InboxReportEntity } from '../domain/inbox-report.entity';

export interface InboxReportRepositoryPort {
  /** Stores a new report, with its event in the same transaction. */
  insert(report: InboxReportEntity): Promise<void>;

  /** One report of the workspace; another workspace's is not found. */
  findOne(organizationId: OrganizationId, id: string): Promise<Option<InboxReportEntity>>;

  /**
   * One page of the workspace's reports in `status`, the newest first, at
   * most `limit`, after `after` when it is given; `next` is where the page
   * after it starts, null on the last.
   */
  findPage(
    organizationId: OrganizationId,
    status: InboxReportStatus,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<InboxReportEntity>>;

  /**
   * Writes the report's answer, with its event, if it is still open in the
   * store. Whether it was: of two answers at once, one gets `false`, and
   * neither its answer nor its event is kept.
   */
  saveAnswer(report: InboxReportEntity): Promise<boolean>;
}
