import {
  BOT_STEP_CAUSE_INSTANT,
  type BotStepCause,
} from '@oppenheimer/shared/schemas/bot-step-cause';
import type { TFunction } from 'i18next';

/**
 * Why a call did not do its work, in the reader's language: its code's words,
 * with when a limit lifts in their time. The API's own words where it has no
 * code: a provider's or a host's error, and a line from before the codes.
 */
export function causeText(
  { reason, cause }: { reason?: string | null; cause?: BotStepCause },
  t: TFunction,
  formatTime: (date: Date) => string,
): string | null {
  if (!cause) return reason ?? null;
  const { code, values, because } = cause;
  const until = values[BOT_STEP_CAUSE_INSTANT];
  return t(`bots.chat.cause.${code}`, {
    ...values,
    ...(until && { [BOT_STEP_CAUSE_INSTANT]: formatTime(new Date(until)) }),
    ...(because && { because: causeText({ cause: because }, t, formatTime) }),
  });
}
