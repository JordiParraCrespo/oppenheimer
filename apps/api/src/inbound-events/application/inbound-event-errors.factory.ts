import { namedErrorClass } from '@oppenheimer/backend-core';
import { InboundEventErrors } from '../domain/inbound-events.errors';

const inboundEventErrorClass = (key: keyof typeof InboundEventErrors) =>
  namedErrorClass('InboundEvent', key, InboundEventErrors[key]);

/**
 * The named classes of the `InboundEventErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const InboundEventUnknownSourceError = inboundEventErrorClass('UNKNOWN_SOURCE');
export const InboundEventDeliveryIdMissingError = inboundEventErrorClass('DELIVERY_ID_MISSING');
