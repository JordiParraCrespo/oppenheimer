import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, SessionId } from '@oppenheimer/shared';
import type { WorkSessionEntity } from '../domain/work-session.entity';

/** A session that runs on a host, whose `hostId` a host-only command can use as is. */
export type HostSession = WorkSessionEntity & { readonly hostId: HostId };

/**
 * What a submodule of this module asks for the session a request acts on. A
 * session outside the scope is not found (`SESSIONS_001`), the same answer as
 * one that does not exist.
 */
export interface SessionLoaderPort {
  find(scope: AccessScope, sessionId: SessionId): Promise<WorkSessionEntity>;
  /** {@link find}, refusing a cloud session (`SESSIONS_039`). */
  findOnHost(scope: AccessScope, sessionId: SessionId): Promise<HostSession>;
  /** Unscoped, for a caller that judged the request by other means, as a share does. */
  findForMachine(sessionId: SessionId): Promise<WorkSessionEntity | null>;
  /** {@link find}, refusing a resolved session (`SESSIONS_005`). */
  requireLive(scope: AccessScope, sessionId: SessionId): Promise<WorkSessionEntity>;
  /** {@link requireLive}, refusing a cloud session too (`SESSIONS_039`). */
  requireLiveOnHost(scope: AccessScope, sessionId: SessionId): Promise<HostSession>;
}
