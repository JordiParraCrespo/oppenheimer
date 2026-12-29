import type {
  SessionTranscriptEntry,
  SessionTranscriptPage,
  SessionTranscriptReason,
  SessionTranscriptStatus,
} from '@oppenheimer/shared';
import type { HostTranscriptPage } from '../application/transcript/session-transcript.port';

/** A page of a session's conversation as its read answers it, or why there is none. */
export class SessionTranscriptResponseMapper {
  /** A page read off the host, its entries already narrowed and redacted. */
  static toPage(
    page: HostTranscriptPage,
    read: {
      entries: SessionTranscriptEntry[];
      status: SessionTranscriptStatus;
      redactions: number;
      nextCursor: string | null;
      startCursor: string | null;
      restarted: boolean;
    },
  ): SessionTranscriptPage {
    return {
      status: read.status,
      reason: null,
      detail: null,
      vendorUrl: null,
      entries: read.entries,
      nextCursor: read.nextCursor,
      startCursor: read.startCursor,
      atEnd: page.atEnd,
      hasEarlier: page.from > 0,
      restarted: read.restarted,
      dropped: page.dropped ?? 0,
      redactions: read.redactions,
    };
  }

  /** An answer with nothing read, and why. */
  static unread(
    status: SessionTranscriptStatus,
    reason: SessionTranscriptReason,
    extra: { detail?: string | null; vendorUrl?: string | null } = {},
  ): SessionTranscriptPage {
    return {
      status,
      reason,
      detail: extra.detail ?? null,
      vendorUrl: extra.vendorUrl ?? null,
      entries: [],
      nextCursor: null,
      startCursor: null,
      atEnd: false,
      hasEarlier: false,
      restarted: false,
      dropped: 0,
      redactions: 0,
    };
  }
}
