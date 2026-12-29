/** What asking a session's host for its ports ended in, as the Browser tab draws it. */
export const SESSION_PORTS_STATES = ['listed', 'host_offline', 'not_supported'] as const;
export type SessionPortsState = (typeof SESSION_PORTS_STATES)[number];
