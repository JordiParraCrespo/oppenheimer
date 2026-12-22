/** The structured records of the flag snapshot's outages: one when it starts, one when it ends. */

export interface FlagSnapshotStaleLog {
  message: 'Feature flag snapshot could not be refreshed; serving the last good one';
  error: string;
}

export function flagSnapshotStaleLog(fields: { error: string }): FlagSnapshotStaleLog {
  return {
    message: 'Feature flag snapshot could not be refreshed; serving the last good one',
    error: fields.error,
  };
}

export interface FlagSnapshotRecoveredLog {
  message: 'Feature flag snapshot recovered';
}

export function flagSnapshotRecoveredLog(): FlagSnapshotRecoveredLog {
  return { message: 'Feature flag snapshot recovered' };
}
