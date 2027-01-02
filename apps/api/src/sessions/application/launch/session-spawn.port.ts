import type { HostId, SessionId } from '@oppenheimer/shared';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';

/**
 * A session's agent asking its host for a child (`session.spawn`), which
 * `relay/` hands here: the child is made as any session is, under the parent,
 * and the host is sent its `session.create`. Refusals are `AppError`s whose
 * code the relay sends back as `command.failed`.
 */
export interface SessionSpawnPort {
  spawn(hostId: HostId, ask: SessionSpawnMessage): Promise<{ sessionId: SessionId }>;
}
