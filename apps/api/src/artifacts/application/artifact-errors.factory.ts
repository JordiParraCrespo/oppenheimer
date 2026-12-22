import { namedErrorClass } from '@oppenheimer/backend-core';
import { ArtifactsErrors } from '../domain/artifacts.errors';

const artifactErrorClass = (key: keyof typeof ArtifactsErrors) =>
  namedErrorClass('Artifact', key, ArtifactsErrors[key]);

/**
 * The named classes of the `ArtifactsErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ArtifactArtifactNotFoundError = artifactErrorClass('ARTIFACT_NOT_FOUND');
export const ArtifactTooManyArtifactsError = artifactErrorClass('TOO_MANY_ARTIFACTS');
export const ArtifactSharedArtifactNotFoundError = artifactErrorClass('SHARED_ARTIFACT_NOT_FOUND');
export const ArtifactArtifactChangedError = artifactErrorClass('ARTIFACT_CHANGED');
