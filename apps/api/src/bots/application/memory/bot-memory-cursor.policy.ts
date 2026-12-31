import {
  isPrintedTimestamptz,
  type ListCursorPolicy,
  listCursorOf,
} from '@oppenheimer/backend-ddd';
import type { BotMemoryOrder } from '@oppenheimer/shared';

/** A `position` as Postgres prints it, far longer than one gets: the cast cannot fail. */
const PRINTED_POSITION = /^-?\d{1,30}(\.\d{1,1000})?$/;

/**
 * Where a walk down what one bot remembers stands: when the last fact was
 * saved, or its place in the document, and its id.
 */
export const botMemoryCursors: Record<BotMemoryOrder, ListCursorPolicy> = {
  newest: listCursorOf('bot-memory', { key: isPrintedTimestamptz }),
  placed: listCursorOf('bot-memory-placed', { key: (key) => PRINTED_POSITION.test(key) }),
};
