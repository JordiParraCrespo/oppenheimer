import { createFileRoute } from '@tanstack/react-router';
import { ArtifactsScreen } from '@/artifacts/screens/artifacts/artifacts';
import { artifactsSearchSchema } from '@/artifacts/screens/artifacts/lib/artifacts-search';

/**
 * Plan's Artifacts: the pages the workspace's bots published, as a gallery,
 * beside Plan's other views. `?q=`, `?bot=`, `?kind=` and `?shared=` narrow
 * the cards.
 */
export const Route = createFileRoute('/_authenticated/plan/artifacts')({
  validateSearch: artifactsSearchSchema,
  component: ArtifactsScreen,
});
