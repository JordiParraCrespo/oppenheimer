import {
  BOT_ATTENDED_ORIGINS,
  BOT_TURN_LANES,
  BOT_TURN_ORIGINS,
  type BotTurnLane,
  type BotTurnOrigin,
} from '@oppenheimer/shared';

/** What a stored turn was queued by; one this version does not know reads as a message. */
export function turnOriginOf(stored: string): BotTurnOrigin {
  return BOT_TURN_ORIGINS.find((origin) => origin === stored) ?? 'message';
}

/** Whether a person is waiting on a turn of this origin. */
export function isAttended(origin: BotTurnOrigin): boolean {
  return BOT_ATTENDED_ORIGINS.some((attended) => attended === origin);
}

/** The queue a stored turn runs on; one from before lanes, or not known, is the owner's. */
export function turnLaneOf(stored: string | null): BotTurnLane {
  return BOT_TURN_LANES.find((lane) => lane === stored) ?? 'owner';
}
