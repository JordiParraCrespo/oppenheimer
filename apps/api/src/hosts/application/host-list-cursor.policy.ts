import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down the hosts a person reaches stands: when the last one was paired, and its id. */
export const hostCursor = listCursorOf('hosts', { key: isPrintedTimestamptz });

/** Where a walk down a person’s pairing tokens stands: when the last one was minted, and its id. */
export const pairingTokenCursor = listCursorOf('pairing-tokens', { key: isPrintedTimestamptz });
