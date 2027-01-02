import type { HostId, SessionId } from '@oppenheimer/shared';
import type { CloudSessionReplyOutcome } from './cloud-session-reply.port';

/**
 * The structured record of a reply a host's Claude Code refused. The runner's
 * catalog code says why; its detail quotes what the CLI printed, which can
 * repeat the reply, so it is left out of the log.
 */
export interface CloudReplyRefusedLog {
  message: 'A host could not send a cloud reply; it waits for its hook';
  sessionId: SessionId;
  replyId: string;
  hostId: HostId;
  code: string;
}

export function cloudReplyRefusedLog(fields: {
  sessionId: SessionId;
  replyId: string;
  outcome: Extract<CloudSessionReplyOutcome, { kind: 'refused' }>;
}): CloudReplyRefusedLog {
  return {
    message: 'A host could not send a cloud reply; it waits for its hook',
    sessionId: fields.sessionId,
    replyId: fields.replyId,
    hostId: fields.outcome.hostId,
    code: fields.outcome.code,
  };
}
