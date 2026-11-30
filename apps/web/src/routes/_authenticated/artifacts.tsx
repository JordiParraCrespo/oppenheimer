import { createFileRoute } from '@tanstack/react-router';
import { ArtifactsScreen } from '@/features/artifacts/screens/artifacts';

/**
 * Artifacts: the pages the workspace's bots published, as a gallery. A page
 * of its own beside the rail, with no sidebar.
 */
export const Route = createFileRoute('/_authenticated/artifacts')({
  staticData: { pane: 'board', sidebar: 'none' },
  component: ArtifactsScreen,
});
