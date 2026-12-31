import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';

/** What a host answered any of its tools, as far as a failure goes. */
export interface HostOutcome {
  kind: string;
  code?: string;
  detail?: string;
}

/** A tool's refusals by the host's code, each with what it means in words. */
export type HostRefusals = Readonly<Record<string, { meaning: string }>>;

/** What a failure's code means when the tool knows it as a refusal; none for a code that may come after the work. */
export const refusalIn = (refusals: HostRefusals, { code }: HostOutcome): string | undefined =>
  code === undefined ? undefined : refusals[code]?.meaning;

/**
 * Why a host did not do what a tool asked, for the person's chat; null when it
 * answered. `refusal` is what the tool knows the code to mean (`refusalIn`). A
 * code it does not know, or a host that went quiet, may come after the work,
 * and the reason says so: read as a plain failure, a push would be made twice.
 */
export function hostFailure(
  outcome: HostOutcome,
  host: string,
  refusal?: string,
): BotStepOutcome | null {
  switch (outcome.kind) {
    case 'host_offline':
      return failedBecause(`${host} is offline`);
    case 'not_supported':
      return failedBecause(`The runner on ${host} is too old for this`);
    case 'timed_out':
      return failedBecause(`${host} did not answer in time; it may have done it`);
    case 'failed':
      return failedBecause(
        refusal
          ? `${host} refused: ${refusal}`
          : `It may have been done, but ${host} failed: ${outcome.detail ?? outcome.code}`,
      );
    default:
      return null;
  }
}
