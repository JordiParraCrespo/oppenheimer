import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

export const ArtifactsErrors = {
  /** No such artifact in the workspace, or, for a bot revising one, not one it published. */
  ARTIFACT_NOT_FOUND: {
    code: 'ARTIFACTS_001',
    message: 'Artifact not found',
    httpStatus: 404,
  },
  /** The workspace keeps `ARTIFACTS_PER_WORKSPACE_MAX`; one has to go before another comes. */
  TOO_MANY_ARTIFACTS: {
    code: 'ARTIFACTS_002',
    message: 'This workspace keeps no more artifacts',
    httpStatus: 409,
  },
  /** No page at that public address: never shared, its link closed, or the page deleted. */
  SHARED_ARTIFACT_NOT_FOUND: {
    code: 'ARTIFACTS_003',
    message: 'This link opens nothing',
    httpStatus: 404,
  },
  /**
   * The page was replaced after the share was decided (a bot's card, or the
   * moment it was read): a link never opens to words nobody approved.
   */
  ARTIFACT_CHANGED: {
    code: 'ARTIFACTS_004',
    message: 'This page changed; look at it again before sharing',
    httpStatus: 409,
  },
} as const satisfies Record<string, ErrorDefinition>;
