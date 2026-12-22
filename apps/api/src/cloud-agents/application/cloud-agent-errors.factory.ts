import { namedErrorClass } from '@oppenheimer/backend-core';
import { CloudAgentErrors } from '../domain/cloud-agents.errors';

const cloudAgentErrorClass = (key: keyof typeof CloudAgentErrors) =>
  namedErrorClass('CloudAgent', key, CloudAgentErrors[key]);

/**
 * The named classes of the `CloudAgentErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const CloudAgentNotConfiguredError = cloudAgentErrorClass('NOT_CONFIGURED');
export const CloudAgentNotConnectedError = cloudAgentErrorClass('NOT_CONNECTED');
export const CloudAgentKeyRefusedError = cloudAgentErrorClass('KEY_REFUSED');
export const CloudAgentProviderUnavailableError = cloudAgentErrorClass('PROVIDER_UNAVAILABLE');
export const CloudAgentRequestRefusedError = cloudAgentErrorClass('REQUEST_REFUSED');
export const CloudAgentAgentBusyError = cloudAgentErrorClass('AGENT_BUSY');
export const CloudAgentProviderNotFoundError = cloudAgentErrorClass('PROVIDER_NOT_FOUND');
