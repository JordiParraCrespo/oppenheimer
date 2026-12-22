import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { CloudAgentErrors } from '../domain/cloud-agents.errors';

const { classes } = namedCatalogErrors('CloudAgent', CloudAgentErrors);

/**
 * The named classes of the `CloudAgentErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const CloudAgentNotConfiguredError = classes.NOT_CONFIGURED;
export const CloudAgentNotConnectedError = classes.NOT_CONNECTED;
export const CloudAgentKeyRefusedError = classes.KEY_REFUSED;
export const CloudAgentProviderUnavailableError = classes.PROVIDER_UNAVAILABLE;
export const CloudAgentRequestRefusedError = classes.REQUEST_REFUSED;
export const CloudAgentAgentBusyError = classes.AGENT_BUSY;
export const CloudAgentProviderNotFoundError = classes.PROVIDER_NOT_FOUND;
export const CloudAgentRateLimitedError = classes.RATE_LIMITED;
