import { createFileRoute, redirect } from '@tanstack/react-router';

/**
 * `/artifacts/<id>`, an artifact's address while Artifacts was a section of
 * the rail: a link a bot or a person passed on then goes on to the page's
 * address under Plan.
 */
export const Route = createFileRoute('/_authenticated/artifacts_/$artifactId')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/plan/artifacts/$artifactId',
      params: { artifactId: params.artifactId },
      replace: true,
    });
  },
});
