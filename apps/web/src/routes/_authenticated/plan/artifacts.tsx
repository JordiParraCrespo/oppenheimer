import { createFileRoute } from '@tanstack/react-router';
import { artifactsSearchSchema } from '@/features/artifacts/lib/artifacts-search';
import { ArtifactsScreen } from '@/features/artifacts/screens/artifacts';

/**
 * Plan's Artifacts: the pages the workspace's bots published, as a gallery,
 * beside Plan's other views. `?q=`, `?bot=`, `?kind=` and `?shared=` narrow
 * the cards.
 */
export const Route = createFileRoute('/_authenticated/plan/artifacts')({
  validateSearch: artifactsSearchSchema,
  component: ArtifactsScreen,
});
