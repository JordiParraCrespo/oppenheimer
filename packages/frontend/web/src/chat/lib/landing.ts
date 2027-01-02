/** The room over a message the chat jumps to where the scroller says none: the first padding of a session's chat. */
const LANDING_PX = 24;

/** How far under the landing a message may start and still be the one being read. */
const READING_SLACK_PX = 40;

/**
 * Where a jump puts a message, from the top of the chat: under whatever floats
 * over it, which the scroller says as its `scroll-padding-top`.
 */
export function landingOf(scroller: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || LANDING_PX;
}

/** The line above which a message has begun, so it is the one being read: past where a jump lands. */
export function readingLineOf(scroller: HTMLElement): number {
  return landingOf(scroller) + READING_SLACK_PX;
}
