import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { SessionErrors } from '../../../domain/sessions.errors';

const { classes } = namedCatalogErrors('Session', SessionErrors);

/** The named classes of the `SessionErrors` entries a share raises. */
export const SessionShareNotFoundError = classes.SHARE_NOT_FOUND;
export const SessionShareSignInRequiredError = classes.SHARE_SIGN_IN_REQUIRED;
export const SessionShareNotInvitedError = classes.SHARE_NOT_INVITED;
