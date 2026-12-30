export const INBOUND_EVENT_REPOSITORY = Symbol('INBOUND_EVENT_REPOSITORY');
/** The hub's published read surface: see `InboundEventLookupPort`. */
export const INBOUND_EVENT_LOOKUP = Symbol('INBOUND_EVENT_LOOKUP');
/** Which subjects of a source some live trigger watches: see `WatchedSubjectsPort`. */
export const WATCHED_SUBJECTS = Symbol('WATCHED_SUBJECTS');
