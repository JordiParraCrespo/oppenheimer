import { turnLaneOf, turnOriginOf } from '../domain/turns/bot-turn-origin.policy';

/** A turn from an older or a newer version still loads, and waits in the queue it was put on. */
it.each([
  ['subscription', 'subscription'],
  ['something_new', 'message'],
])('reads the origin %s as %s', (stored, origin) => {
  expect(turnOriginOf(stored)).toBe(origin);
});

it.each([
  ['background', 'background'],
  ['bots', 'bots'],
  [null, 'owner'],
  ['something_new', 'owner'],
])('reads the lane %s as %s', (stored, lane) => {
  expect(turnLaneOf(stored)).toBe(lane);
});
