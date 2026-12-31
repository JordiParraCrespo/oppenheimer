import type { HostId } from '@oppenheimer/shared';

/**
 * The structured record of a child that could not be started for a fault of
 * ours. The stack goes beside it, as the logger's second argument; the error
 * itself never goes in the record, because a database error carries the
 * statement's parameters, the child's prompt among them.
 */
export interface ChildNotStartedLog {
  message: 'a child could not be started';
  hostId: HostId;
}

export function childNotStartedLog(fields: { hostId: HostId }): ChildNotStartedLog {
  return { message: 'a child could not be started', hostId: fields.hostId };
}
