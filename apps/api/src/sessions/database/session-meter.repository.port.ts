import type { HostId, SessionId } from '@oppenheimer/shared';
import type { UsageReportedPayload } from '@oppenheimer/shared/protocol';

/**
 * What runners meter of sessions (`session_token_usage`, `session_tool_usage`,
 * `plan_limit_sample`). Written from the runner link, so every write is
 * checked against the host that presented the credential.
 */
export interface SessionMeterRepositoryPort {
  /**
   * Stores one usage report for a session the host holds, keeping the
   * greatest of each running total. False, writing nothing, when the session
   * is not this host's.
   */
  recordForHost(
    hostId: HostId,
    sessionId: SessionId,
    report: UsageReportedPayload,
  ): Promise<boolean>;
}
