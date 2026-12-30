import { createFileRoute } from '@tanstack/react-router';
import { SharedArtifactScreen } from '@/artifacts/screens/shared-artifact/shared-artifact';

/**
 * A shared artifact, as anyone with its link opens it: `/a/<slug>`. Outside
 * both `_auth` and `_authenticated`, since the reader may have no account;
 * the API decides what the address opens.
 */
export const Route = createFileRoute('/a/$slug')({ component: SharedArtifactPage });

function SharedArtifactPage() {
  const { slug } = Route.useParams();
  return <SharedArtifactScreen slug={slug} />;
}
