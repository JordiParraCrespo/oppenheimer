import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { SessionErrors } from '../../../domain/sessions.errors';

const { classes } = namedCatalogErrors('Session', SessionErrors);

/** The named classes of the `SessionErrors` entries a preview raises. */
export const SessionFoldersTimedOutError = classes.FOLDERS_TIMED_OUT;
export const SessionPreviewsNotConfiguredError = classes.PREVIEWS_NOT_CONFIGURED;
