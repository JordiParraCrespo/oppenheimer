import { isSendingBotTurn } from '@oppenheimer/frontend-consumer';

/**
 * Whether the newest message you sent went from `was` to `now` because the
 * stored message took the place of the one drawn on send: the same send under
 * the API's id, not another one.
 */
export function isSendStored(was: string | undefined, now: string | undefined): boolean {
  return was !== undefined && isSendingBotTurn(was) && now !== undefined && !isSendingBotTurn(now);
}
