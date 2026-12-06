import { createFileRoute } from '@tanstack/react-router';
import { artifactsSearchSchema } from '@/features/artifacts/lib/artifacts-search';
import { ArtifactsScreen } from '@/features/artifacts/screens/artifacts';

/**
 * Artifacts: the pages the workspace's bots published, as a gallery. A page
 * of its own beside the rail, with no sidebar. `?q=`, `?bot=`, `?kind=` and
 * `?shared=` narrow the cards.
 */
export const Route = createFileRoute('/_authenticated/artifacts')({
  validateSearch: artifactsSearchSchema,
  staticData: { pane: 'board', sidebar: 'none' },
  component: ArtifactsScreen,
});
