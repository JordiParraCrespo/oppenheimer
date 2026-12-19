import {
  heyApiSdk,
  type InboxMarkResponseDto,
  type InboxReportResponseDto,
} from '@oppenheimer/api-client';
import { AppError, callApi } from '@oppenheimer/frontend-core';
import { INBOX_MARKS_LOOKUP_MAX, INBOX_REPORTS_PAGE_MAX } from '@oppenheimer/shared/schemas/inbox';
import { injectable } from 'inversify';
import { InboxErrors } from './inbox.errors';
import { type InboxMark, InboxMarkEntity } from './inbox-mark.entity';
import { InboxReportEntity, type InboxReportWalk } from './inbox-report.entity';

/** How far the open reports are walked: five thousand reports, a page of a hundred at a time. */
const REPORT_WALK_PAGES_MAX = 50;

function toEntity(dto: InboxMarkResponseDto): InboxMarkEntity {
  return new InboxMarkEntity(
    dto.itemKey,
    dto.mark,
    dto.until ? new Date(dto.until) : null,
    new Date(dto.updatedAt),
  );
}

function toReport(dto: InboxReportResponseDto): InboxReportEntity {
  return new InboxReportEntity(
    dto.id,
    dto.title,
    dto.body,
    dto.source,
    dto.link,
    dto.images,
    dto.status,
    new Date(dto.createdAt),
  );
}

/**
 * The caller's Inbox marks (`/v1/inbox/marks`, read by key) and the
 * workspace's reports (`/v1/inbox/reports`).
 */
@injectable()
export class InboxRepository {
  /**
   * The caller's marks on these occurrences, asked by key in lookups of at
   * most {@link INBOX_MARKS_LOOKUP_MAX}, side by side: an occurrence with no
   * mark, or whose snooze has ended, has none in the answer. One lookup
   * failing fails the read, since a mark left out would put a done item back.
   */
  lookupMarks(itemKeys: readonly string[]): Promise<InboxMarkEntity[]> {
    return callApi(InboxErrors.FETCH_MARKS_FAILED, async (api) => {
      const keys = [...new Set(itemKeys)];
      const chunks: string[][] = [];
      for (let at = 0; at < keys.length; at += INBOX_MARKS_LOOKUP_MAX) {
        chunks.push(keys.slice(at, at + INBOX_MARKS_LOOKUP_MAX));
      }
      const answers = await Promise.all(
        chunks.map((chunk) => api.body(heyApiSdk.lookupInboxMarks({ body: { itemKeys: chunk } }))),
      );
      return answers.flat().map(toEntity);
    });
  }

  /** Marks one occurrence, replacing whatever mark it had. `until` comes with a snooze only. */
  putMark(itemKey: string, mark: InboxMark, until?: Date): Promise<InboxMarkEntity> {
    return callApi(InboxErrors.PUT_MARK_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.putInboxMark({
          path: { itemKey },
          body: { mark, ...(until ? { until: until.toISOString() } : {}) },
        }),
      );
      return toEntity(data);
    });
  }

  /**
   * Marks a selection in one request, or clears each one's mark (`null`), and
   * answers the caller's marks in force on the selection afterwards.
   */
  putMarks(
    itemKeys: readonly string[],
    mark: InboxMark | null,
    until?: Date,
  ): Promise<InboxMarkEntity[]> {
    return callApi(InboxErrors.PUT_MARK_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.putInboxMarks({
          body: { itemKeys: [...itemKeys], mark, ...(until ? { until: until.toISOString() } : {}) },
        }),
      );
      return data.map(toEntity);
    });
  }

  /** Clears an occurrence's mark: Bring back, Restore priority. Idempotent. */
  deleteMark(itemKey: string): Promise<void> {
    return callApi(InboxErrors.DELETE_MARK_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteInboxMark({ path: { itemKey } }));
    });
  }

  /**
   * Every report still waiting on the person, newest first, walked by cursor
   * at the largest page the API allows, up to {@link REPORT_WALK_PAGES_MAX}
   * pages. The first page failing is the read failing; a later one keeps the
   * reports read until then and says it stopped short, as reaching the bound
   * does.
   */
  async findOpenReports(): Promise<InboxReportWalk> {
    const reports: InboxReportEntity[] = [];
    let cursor: string | undefined;
    for (let page = 1; page <= REPORT_WALK_PAGES_MAX; page++) {
      let next: string | null;
      try {
        next = await this.readReportPage(reports, cursor);
      } catch (error) {
        if (page === 1) throw error;
        return {
          reports,
          stoppedShort: new AppError(InboxErrors.REPORTS_STOPPED_SHORT, { cause: error }),
        };
      }
      // A cursor the walk already sent would loop for ever; stop instead.
      if (!next || next === cursor) return { reports, stoppedShort: null };
      cursor = next;
    }
    return { reports, stoppedShort: new AppError(InboxErrors.REPORTS_STOPPED_SHORT) };
  }

  /** One page of the open reports into `into`; the cursor for the next, null after the last. */
  private readReportPage(into: InboxReportEntity[], cursor?: string): Promise<string | null> {
    return callApi(InboxErrors.FETCH_REPORTS_FAILED, async (api) => {
      const { data, meta } = await api.body(
        heyApiSdk.findInboxReports({
          query: { status: 'open', limit: INBOX_REPORTS_PAGE_MAX, ...(cursor ? { cursor } : {}) },
        }),
        (body) => Array.isArray(body.data),
      );
      into.push(...data.map(toReport));
      return meta.nextCursor ?? null;
    });
  }

  /** A report's picture, for its card to draw: the API serves the bytes only to whoever may read it. */
  readReportImage(reportId: string, imageId: string): Promise<Blob> {
    return callApi(InboxErrors.READ_REPORT_IMAGE_FAILED, async (api) => {
      const body = await api.body(
        heyApiSdk.readInboxReportImage({ path: { id: reportId, imageId }, parseAs: 'blob' }),
      );
      return body as unknown as Blob;
    });
  }

  /** Answers a report, once: the API refuses a second answer (`INBOX_006`). */
  answerReport(id: string, text: string): Promise<InboxReportEntity> {
    return callApi(InboxErrors.ANSWER_REPORT_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.answerInboxReport({ path: { id }, body: { text } }));
      return toReport(data);
    });
  }
}
