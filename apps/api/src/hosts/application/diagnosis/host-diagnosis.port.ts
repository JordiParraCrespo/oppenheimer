import type { HostId } from '@oppenheimer/shared';
import type { HostDiagnosisMessage } from '@oppenheimer/shared/protocol';

/** One thing the runner looked at on its host, and what it found. */
export type HostFinding = HostDiagnosisMessage['findings'][number];

/**
 * What asking came back with: the findings, or why there are none (no link, a
 * runner too old to be asked, no answer in time, or its own refusal).
 */
export type HostDiagnosisOutcome =
  | { kind: 'diagnosed'; findings: HostFinding[] }
  | { kind: 'host_offline' }
  | { kind: 'not_supported' }
  | { kind: 'timed_out' }
  | { kind: 'failed'; code: string; detail?: string };

/** Asks a host's runner, now, for the checks `runner doctor` makes. */
export interface HostDiagnosisPort {
  diagnose(hostId: HostId): Promise<HostDiagnosisOutcome>;
}
