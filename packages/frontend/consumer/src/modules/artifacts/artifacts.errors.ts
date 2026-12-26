import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

/**
 * Client-side fallbacks for Artifacts, used only when the API could not be
 * reached or answered with something that is not a problem document.
 */
export const ArtifactsErrors = {
  FETCH_ARTIFACTS_FAILED: { code: 'ARTIFACTS_CLIENT_001', message: 'Failed to load Artifacts' },
  FETCH_ARTIFACT_FAILED: { code: 'ARTIFACTS_CLIENT_002', message: 'Failed to load that page' },
  DELETE_ARTIFACT_FAILED: { code: 'ARTIFACTS_CLIENT_003', message: 'Failed to delete that page' },
  SHARE_ARTIFACT_FAILED: { code: 'ARTIFACTS_CLIENT_004', message: 'Failed to share that page' },
  UNSHARE_ARTIFACT_FAILED: { code: 'ARTIFACTS_CLIENT_005', message: 'Failed to stop sharing' },
  FETCH_SHARED_ARTIFACT_FAILED: {
    code: 'ARTIFACTS_CLIENT_006',
    message: 'Failed to open that link',
  },
} as const satisfies Record<string, ErrorDefinition>;
