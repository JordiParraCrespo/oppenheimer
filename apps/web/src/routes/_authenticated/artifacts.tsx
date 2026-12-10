import { createFileRoute, redirect } from '@tanstack/react-router';

/**
 * `/artifacts`, where Artifacts lived while it was a section of the rail
 * (2026-11-29 to 2026-12-07): an old link or bookmark goes on to Plan's
 * Artifacts, its filters kept for that route's schema to read.
 */
export const Route = createFileRoute('/_authenticated/artifacts')({
  beforeLoad: () => {
    throw redirect({ to: '/plan/artifacts', search: true, replace: true });
  },
});
