import { useDeploymentCapabilities, useFeatureFlag } from '@oppenheimer/frontend-core/react';
import type { PreviewTab } from '../../lib/preview-open';

/**
 * The previews this console and deployment can show beside a session, given
 * its host: the Browser needs a preview domain, the Simulator only its flag,
 * the Desktop its flag and a host (a cloud session has none).
 */
export function usePreviewsOffered(): (hostId: string | null) => PreviewTab[] {
  const { data: deployment } = useDeploymentCapabilities();
  const browser =
    useFeatureFlag('session_browser_preview') && Boolean(deployment?.session_previews);
  const simulator = useFeatureFlag('session_device_preview');
  const desktop = useFeatureFlag('host_desktop');
  return (hostId) => [
    ...(browser ? (['browser'] as const) : []),
    ...(simulator ? (['simulator'] as const) : []),
    ...(desktop && hostId ? (['desktop'] as const) : []),
  ];
}
