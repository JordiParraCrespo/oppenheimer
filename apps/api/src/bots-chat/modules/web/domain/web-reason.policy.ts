import {
  type BotStepCause,
  causeOf,
  causeWords,
} from '../../../domain/messages/bot-step-cause.policy';

/** Why a page or an image was not had: in words for the model, with its advice, and for the person's chat. */
export interface WebMiss {
  reason: string;
  cause: BotStepCause;
}

/** The most pages one turn may open: why the next one was not, for the person's chat. */
export const pagesSpent = (max: number): BotStepCause =>
  causeOf('pagesSpent', { max: String(max) });

/** A miss whose words are the same for the model and the person: there is no advice to give. */
export const plainMiss = (cause: BotStepCause): WebMiss => ({ reason: causeWords(cause), cause });

const NONE = {
  pages: { alone: 'noPageRead', because: 'noPageReadBecause' },
  images: { alone: 'noImageShown', because: 'noImageShownBecause' },
} as const;

/**
 * Why none of the things asked for was had: the cause they share, behind
 * "None of the 2 pages was read" when there were several; that alone when they
 * failed for different ones. Null when nothing was asked for.
 */
export function sharedCause(
  causes: readonly BotStepCause[],
  what: keyof typeof NONE,
): BotStepCause | null {
  const [first] = causes;
  if (!first || causes.length === 1) return first ?? null;
  const count = String(causes.length);
  const same = new Set(causes.map(causeWords)).size === 1;
  return same
    ? causeOf(NONE[what].because, { count, because: first })
    : causeOf(NONE[what].alone, { count });
}
