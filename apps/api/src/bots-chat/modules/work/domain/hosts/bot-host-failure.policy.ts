import { BOT_HOST_REFUSALS, type BotHostRefusal } from '@oppenheimer/shared/schemas/bot-step-cause';
import { type BotStepCause, causeOf } from '../../../../domain/messages/bot-step-cause.policy';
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

/** A tool's refusals by the host's code, each with what it means in words for the model. */
export type HostRefusals<Said = { meaning: string }> = Readonly<
  Partial<Record<BotHostRefusal, Said>>
>;

/** A host's code when it is a refusal we know: what a host sends is any text. */
const knownRefusal = (code: string | undefined): BotHostRefusal | undefined =>
  BOT_HOST_REFUSALS.find((each) => each === code);

/** What a tool says of a code, when it is one of its refusals. */
export const refusalSaid = <Said>(
  refusals: HostRefusals<Said>,
  code: string | undefined,
): Said | undefined => {
  const known = knownRefusal(code);
  return known && refusals[known];
};

/** What a failure's code means when the tool knows it as a refusal; none for a code that may come after the work. */
export const refusalIn = (
  refusals: HostRefusals,
  { code }: HostOutcome,
): BotStepCause | undefined => {
  const known = knownRefusal(code);
  return known && refusals[known] ? causeOf(known) : undefined;
};

/**
 * Why a host did not do what a tool asked, for the person's chat; null when it
 * answered. `host` is null when it cannot be named, and is then "the session's
 * host". `refusal` is what the tool knows the code to mean (`refusalIn`). A
 * code it does not know, or a host that went quiet, may come after the work,
 * and the reason says so: read as a plain failure, a push would be made twice.
 */
export function hostFailure(
  outcome: HostOutcome,
  host: string | null,
  refusal?: BotStepCause,
): BotStepOutcome | null {
  switch (outcome.kind) {
    case 'host_offline':
      return failedBecause(host ? causeOf('hostOffline', { host }) : causeOf('sessionHostOffline'));
    case 'not_supported':
      return failedBecause(host ? causeOf('hostTooOld', { host }) : causeOf('sessionHostTooOld'));
    case 'timed_out':
      return failedBecause(host ? causeOf('hostSilent', { host }) : causeOf('sessionHostSilent'));
    case 'failed':
      return failedBecause(failureCause(outcome, host, refusal));
    default:
      return null;
  }
}

/** A failure a host answered with: a refusal, which did nothing, or one that may have come after the work. */
function failureCause(
  { code, detail = code ?? '' }: HostOutcome,
  host: string | null,
  because?: BotStepCause,
): BotStepCause {
  // With no host to name, nobody is said to refuse: a session that has none is refused here, by no host.
  if (because) {
    return host
      ? causeOf('hostRefused', { host, because })
      : causeOf('refusedUnnamed', { because });
  }
  return host ? causeOf('hostUnsure', { host, detail }) : causeOf('sessionHostUnsure', { detail });
}
