import { dateFormatter } from '@oppenheimer/frontend-web';
import {
  BOT_STEP_CAUSE_INSTANTS,
  type BotStepCause,
} from '@oppenheimer/shared/schemas/bot-step-cause';
import type { TFunction } from 'i18next';

/** How a cause's instants are written for the reader: one within the hour, and one days away. */
export interface CauseFormat {
  time: (at: Date) => string;
  day: (at: Date) => string;
}

/** A cause's instants as the chat writes them: a clock time, and a date. */
export const chatCauseFormat = (locale: string): CauseFormat => ({
  time: (at) => dateFormatter(locale, { timeStyle: 'short' }).format(at),
  day: (at) => dateFormatter(locale, { dateStyle: 'medium' }).format(at),
});

/**
 * Why a call did not do its work or waits for its owner, or why a subagent
 * stopped, in the reader's language: its code's words,
 * an error of the API's catalog as the console says that code anywhere else.
 * The stored words where it has no code (a provider's error, a tool's refusal,
 * a line from before the codes), or the catalog's has no words here.
 */
export function causeText(
  { reason, cause }: { reason?: string | null; cause?: BotStepCause },
  t: TFunction,
  format: CauseFormat,
): string | null {
  if (!cause) return reason ?? null;
  const { code, values, because } = cause;
  if (code === 'catalogError') {
    const said = t(`errors.byCode.${values.error}`, { defaultValue: '' });
    if (said || reason) return said || (reason ?? null);
  }
  const { time, day } = BOT_STEP_CAUSE_INSTANTS;
  return t(`bots.chat.cause.${code}`, {
    ...values,
    ...(values[time] && { [time]: format.time(new Date(values[time])) }),
    ...(values[day] && { [day]: format.day(new Date(values[day])) }),
    ...(because && { because: causeText({ cause: because }, t, format) }),
  });
}
