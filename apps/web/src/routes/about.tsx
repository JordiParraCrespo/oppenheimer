import { createFileRoute } from '@tanstack/react-router';
import { AboutScreen } from '@/public/screens/about';

export const Route = createFileRoute('/about')({ component: PublicAboutPage });

function PublicAboutPage() {
  return <AboutScreen />;
}
