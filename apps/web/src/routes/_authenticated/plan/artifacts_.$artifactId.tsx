import { createFileRoute } from '@tanstack/react-router';
import { ArtifactScreen } from '@/features/artifacts/screens/artifact';

/**
 * One artifact, filling the pane under a bar of its own: its HTML in the
 * sandboxed visuals frame, or its Markdown drawn by the console.
 */
export const Route = createFileRoute('/_authenticated/plan/artifacts_/$artifactId')({
  staticData: { pane: 'full', bar: 'own', sidebar: 'none' },
  component: ArtifactRoute,
});

function ArtifactRoute() {
  const { artifactId } = Route.useParams();
  return <ArtifactScreen artifactId={artifactId} />;
}
