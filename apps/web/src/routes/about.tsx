import { createFileRoute } from '@tanstack/react-router';
import { LandingScreen } from '@/public/screens/landing/landing';

/** The landing page for anyone, signed in or not: `/` sends a signed-in reader to the console. */
export const Route = createFileRoute('/about')({ component: AboutPage });

function AboutPage() {
  return <LandingScreen />;
}
