import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { SessionTranscriptFrom, SessionTranscriptPage } from '@oppenheimer/shared';
import { SessionTranscriptCursorInvalidError } from '../../application/session-errors.factory';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type {
  HostTranscriptRequest,
  SessionTranscriptPort,
} from '../../application/transcript/session-transcript.port';
import { transcriptEntriesOf } from '../../application/transcript/transcript-entries.factory';
import {
  decodeTranscriptCursor,
  encodeTranscriptCursor,
  redactEntry,
  transcriptPageStatus,
  transcriptReasonStatus,
  transcriptRefusalReason,
} from '../../domain/transcript/session-transcript.policy';
import { SessionTranscriptResponseMapper } from '../../dtos/session-transcript-response.mapper';
import { SESSION_TRANSCRIPT } from '../../sessions.di-tokens';
import { FindSessionTranscriptQuery } from './find-session-transcript.query';

/**
 * A page of a session's conversation. The session is read first, in the
 * caller's scope, and that read is the
 * authorization: one outside it is not found, whatever the cursor says. A
 * cloud session's conversation is at its vendor, which no supported API reads
 * for us, so it is `unsupported` with the vendor's link and its host is never
 * asked. Anything else is asked of the host live, and what comes back is
 * narrowed, has its secrets taken out, and says how complete it is.
 */
@QueryHandler(FindSessionTranscriptQuery)
export class FindSessionTranscriptQueryHandler
  implements IQueryHandler<FindSessionTranscriptQuery, SessionTranscriptPage>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(SESSION_TRANSCRIPT)
    private readonly transcripts: SessionTranscriptPort,
  ) {}

  async execute(query: FindSessionTranscriptQuery): Promise<SessionTranscriptPage> {
    const session = await this.loader.find(query.scope, query.sessionId);
    if (session.place === 'cloud' || session.hostId === null) {
      return SessionTranscriptResponseMapper.unread('unsupported', 'cloud_vendor', {
        vendorUrl: session.vendorUrl,
      });
    }
    const request = requestOf(query.cursor, query.limit, query.from);
    const outcome = await this.transcripts.read(session.hostId, session.id, request);
    switch (outcome.kind) {
      case 'page': {
        const { page } = outcome;
        const redacted = transcriptEntriesOf(page.entries).map(redactEntry);
        const entries = redacted.map((each) => each.entry);
        return SessionTranscriptResponseMapper.toPage(page, {
          entries,
          status: transcriptPageStatus({
            entries,
            dropped: page.dropped ?? 0,
            partial: page.partial ?? false,
          }),
          redactions: redacted.reduce((sum, each) => sum + each.redactions, 0),
          nextCursor: page.conversation
            ? encodeTranscriptCursor({ conversation: page.conversation, after: page.next })
            : null,
          startCursor: page.conversation
            ? encodeTranscriptCursor({ conversation: page.conversation, after: page.from })
            : null,
          restarted: page.restarted ?? false,
        });
      }
      case 'host_offline':
      case 'timed_out':
        return SessionTranscriptResponseMapper.unread('unavailable', outcome.kind);
      case 'not_supported':
        return SessionTranscriptResponseMapper.unread('unsupported', 'runner_too_old');
      case 'failed': {
        const reason = transcriptRefusalReason(outcome.code);
        return SessionTranscriptResponseMapper.unread(transcriptReasonStatus(reason), reason, {
          detail: outcome.code,
        });
      }
    }
  }
}

/** The host's request for a cursor, or the refusal of one this API did not mint. */
function requestOf(
  cursor: string | undefined,
  limit: number,
  from: SessionTranscriptFrom,
): HostTranscriptRequest {
  if (cursor === undefined) {
    return from === 'start' ? { limit, from } : { limit };
  }
  const decoded = decodeTranscriptCursor(cursor);
  if (!decoded) {
    throw new SessionTranscriptCursorInvalidError({
      detail:
        'Read without a cursor (from=start or from=latest) and continue from the nextCursor it gives.',
    });
  }
  return { limit, ...decoded };
}
