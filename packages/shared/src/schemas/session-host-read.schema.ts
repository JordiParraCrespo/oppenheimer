/**
 * What asking a session's host for its windows, changes or ports ended in.
 * `host_offline` (no link) and `not_supported` (its runner cannot answer) come
 * with an empty list.
 */
export const SESSION_HOST_READ_STATES = ['listed', 'host_offline', 'not_supported'] as const;

export type SessionHostReadState = (typeof SESSION_HOST_READ_STATES)[number];
