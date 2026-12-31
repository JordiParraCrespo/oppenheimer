import { AppError } from '@oppenheimer/backend-core';
import { ExceptionBase } from '@oppenheimer/backend-ddd';
import { AutomationErrors } from '../../../automations/domain/automations.errors';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { TelegramErrors } from '../../../telegram/domain/telegram.errors';
import { WhatsappErrors } from '../../../whatsapp/domain/whatsapp.errors';
import { type BotStepCause, causeOf } from '../../domain/messages/bot-step-cause.policy';

/**
 * Errors whose own words in the console would mislead here (they speak of a
 * page the reader has open, a file, a try again), or that it has none for. The
 * modules this one does not import are named by their code; the spec holds each
 * to its error.
 */
const CAUSE_BY_ERROR: Readonly<Record<string, BotStepCause>> = {
  // The Plan's: a move the board outran, and an edit of an older version.
  TASKS_006: causeOf('changedMeanwhile'),
  TASKS_008: causeOf('changedMeanwhile'),
  [BotErrors.DOCUMENT_CONFLICT.code]: causeOf('changedMeanwhile'),
  [BotErrors.MEMORY_CONFLICT.code]: causeOf('changedMeanwhile'),
  [AutomationErrors.VERSION_CONFLICT.code]: causeOf('changedMeanwhile'),
  'GENERIC.VERSION_CONFLICT': causeOf('changedMeanwhile'),
  // A session stopped, and one whose host went offline: the console says both of a file.
  SESSIONS_014: causeOf('sessionStopped'),
  SESSIONS_016: causeOf('sessionHostOffline'),
  'GENERIC.NOT_FOUND': causeOf('notFound'),
  'GENERIC.ARGUMENT_INVALID': causeOf('inputInvalid'),
  'GENERIC.ARGUMENT_NOT_PROVIDED': causeOf('inputInvalid'),
  'GENERIC.ARGUMENT_OUT_OF_RANGE': causeOf('inputInvalid'),
  // Said of a send with no answer from its host; one the host refused carries its `upstreamCode`.
  [TelegramErrors.SEND_FAILED.code]: causeOf('sendUnconfirmed'),
  [WhatsappErrors.SEND_FAILED.code]: causeOf('sendUnconfirmed'),
};

/**
 * An error a tool threw, as a code for the person's chat; null when only its
 * own words say it: what a host or a system answered.
 */
export function causeOfError(error: unknown): BotStepCause | null {
  if (error instanceof AppError && (error.upstreamMessage || error.extensions.upstreamCode)) {
    return null;
  }
  if (error instanceof AppError || error instanceof ExceptionBase) {
    return CAUSE_BY_ERROR[error.code] ?? causeOf('catalogError', { error: error.code });
  }
  return causeOf('unexpected');
}
