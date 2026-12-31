/** The most pages one turn may open: why the next one was not, for the person's chat. */
export const pagesSpent = (max: number): string => `Over the ${max} pages one turn may open`;

/**
 * Why a page or an image was not had, for the person's chat: what happened,
 * without the advice to the bot. Every such reason is one sentence that says
 * what happened, and any after it tell the bot what to do about it.
 */
export function whatHappened(reason: string): string {
  const [first] = reason.split(/(?<=\.)\s/);
  return first;
}

/**
 * Why none of the things asked for was had: the reason they share, after
 * "None of the 2 pages was read" when there were several; that alone when they
 * failed for different reasons.
 */
export function sharedReason(
  reasons: readonly string[],
  noneOf: (count: number) => string,
): string | null {
  const [reason = null, ...others] = new Set(reasons);
  if (reasons.length <= 1) return reason;
  const none = noneOf(reasons.length);
  return others.length > 0 ? none : `${none}: ${reason}`;
}
