import type { ModelErrorKind } from '../models/model.errors.js';
import type { BotEngineFailure } from './bot-turn.types.js';

const FAILURE_OF_KIND: Record<ModelErrorKind, BotEngineFailure> = {
  rate_limited: 'rate_limit',
  overloaded: 'unavailable',
  network: 'unavailable',
  auth: 'credential',
  bad_request: 'refused',
  context_too_long: 'context',
};

/** A model error's kind as the turn's failure. An account out of credit is its own: waiting does not cure it. */
export function failureOfKind(error: {
  kind: ModelErrorKind;
  outOfCredit?: boolean;
}): BotEngineFailure {
  if (error.outOfCredit) return 'usage_limit';
  return FAILURE_OF_KIND[error.kind];
}
