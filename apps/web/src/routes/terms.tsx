import { createFileRoute } from '@tanstack/react-router';
import { TermsScreen } from '@/public/screens/terms';

export const Route = createFileRoute('/terms')({ component: TermsPage });

function TermsPage() {
  return <TermsScreen />;
}
