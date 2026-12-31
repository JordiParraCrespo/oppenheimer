import { causeWords } from '../domain/messages/bot-step-cause.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../domain/messages/bot-step-outcome.policy';

/** The code and values of why a call did not do its work. */
export const codedCause = (data: Record<string, string> | undefined) =>
  stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.cause;

/**
 * Why a call did not do its work, as the chat stores it, once it is known to
 * be there as a code too. A tool that hands over English alone leaves a
 * Spanish chat in English, and its words read the same.
 */
export function codedReason(data: Record<string, string> | undefined): string | null | undefined {
  const outcome = stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY]);
  if (!outcome?.reason) return outcome?.reason;
  if (!outcome.cause) throw new Error(`"${outcome.reason}" has no code`);
  return causeWords(outcome.cause).slice(0, 300) === outcome.reason
    ? outcome.reason
    : `"${outcome.reason}" is not what its code says`;
}
