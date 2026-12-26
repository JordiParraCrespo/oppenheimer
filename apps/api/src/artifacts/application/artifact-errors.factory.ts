import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { ArtifactsErrors } from '../domain/artifacts.errors';

const { classes } = namedCatalogErrors('Artifact', ArtifactsErrors);

/**
 * The named classes of the `ArtifactsErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ArtifactArtifactNotFoundError = classes.ARTIFACT_NOT_FOUND;
export const ArtifactTooManyArtifactsError = classes.TOO_MANY_ARTIFACTS;
export const ArtifactSharedArtifactNotFoundError = classes.SHARED_ARTIFACT_NOT_FOUND;
export const ArtifactArtifactChangedError = classes.ARTIFACT_CHANGED;
