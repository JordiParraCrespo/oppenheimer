import {
  attachTicketResponseSchema,
  closedSessionWindowResponseSchema,
  openedSessionWindowResponseSchema,
  paginatedSessionsResponseSchema,
  sentSessionPromptResponseSchema,
  sessionCheckoutResponseSchema,
  sessionCloseRefusalResponseSchema,
  sessionCloseRequestResponseSchema,
  sessionCloudRunResponseSchema,
  sessionLastReportResponseSchema,
  sessionLaunchResponseSchema,
  sessionPageMetaSchema,
  sessionResponseSchema,
  sessionTerminalWindowSchema,
  sessionUnattendedResponseSchema,
  sessionWindowAgentMissingSchema,
  sessionWindowsResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/**
 * One repository checked out for this session.
 *
 * `repositoryFullName`, `baseBranch` and `branch` are here rather than on the session
 * because with several checkouts they are per-checkout facts. The status line above
 * a terminal shows the cwd checkout's `repo · branch` plus a count.
 */
export class SessionCheckoutResponseDto extends createZodDto(sessionCheckoutResponseSchema) {}

/**
 * How the agent was started.
 *
 * It is on the read as well as the write because the console shows the engine
 * button on a session that already exists, and because a restart has to
 * reproduce the launch. What each
 * value means to a given CLI is catalog data in `@oppenheimer/shared`, not
 * something this API translates.
 */
export class SessionLaunchResponseDto extends createZodDto(sessionLaunchResponseSchema) {}

/**
 * A close the host has not answered yet. A close is a request the host carries out,
 * so a deleted session stays unresolved until it does; while this is set the console
 * draws the row as deleting, and the host's next hello is sent the close again.
 */
export class SessionCloseRequestResponseDto extends createZodDto(
  sessionCloseRequestResponseSchema,
) {}

/** The last turn's end, read or not. */
export class SessionLastReportResponseDto extends createZodDto(sessionLastReportResponseSchema) {}

/** A live session that has sat quiet past the deployment's threshold and should appear in the Inbox. */
export class SessionUnattendedResponseDto extends createZodDto(sessionUnattendedResponseSchema) {}

/** The host's refusal of the last close, until it is asked again or the session restarts. */
export class SessionCloseRefusalResponseDto extends createZodDto(
  sessionCloseRefusalResponseSchema,
) {}

/**
 * A cloud session's vendor half: whose agent it is, its page, and what the
 * vendor last said about its run. The session's `state` is the fold of what
 * that said; this is what a row shows beside it and opens.
 */
export class SessionCloudRunResponseDto extends createZodDto(sessionCloudRunResponseSchema) {}

export class SessionResponseDto extends createZodDto(sessionResponseSchema) {}

/**
 * Where the caller is in the result set. Page mode answers the counts; cursor
 * mode answers only `limit` and `nextCursor`, because a cursor walk never counts.
 */
export class SessionPageMetaDto extends createZodDto(sessionPageMetaSchema) {}

export class PaginatedSessionsResponseDto extends createZodDto(paginatedSessionsResponseSchema) {}

/**
 * What `POST /sessions/{id}/attach-ticket` answers.
 *
 * The client presents `ticket` as a **WebSocket subprotocol**, never as a query
 * parameter: reverse proxies, CDNs and load balancers log request lines by
 * default, and this ticket buys an interactive shell. One ticket, one attach; every
 * reconnect mints a fresh one.
 */
export class AttachTicketResponseDto extends createZodDto(attachTicketResponseSchema) {}

/** `POST /sessions/{id}/prompt`: where the prompt landed in the log, and the session. */
export class SentSessionPromptResponseDto extends createZodDto(sentSessionPromptResponseSchema) {}

export class SessionWindowAgentMissingDto extends createZodDto(sessionWindowAgentMissingSchema) {}

export class SessionTerminalWindowDto extends createZodDto(sessionTerminalWindowSchema) {}

export class SessionWindowsResponseDto extends createZodDto(sessionWindowsResponseSchema) {}

export class OpenedSessionWindowResponseDto extends createZodDto(
  openedSessionWindowResponseSchema,
) {}

export class ClosedSessionWindowResponseDto extends createZodDto(
  closedSessionWindowResponseSchema,
) {}
