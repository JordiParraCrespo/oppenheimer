import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';

/** The ranges this address took before Analytics had tabs, as the tabs' shared range names them. */
const RANGE_OF = { week: 'd7', month: 'd30', quarter: 'd90' } as const;

/**
 * Pull request analytics moved to Analytics' GitHub tab; an old link or
 * bookmark lands there with its range. A month was the old default, so an
 * address without one keeps it: the tabs' 30 days.
 */
export const Route = createFileRoute('/_authenticated/pulls/analytics')({
  validateSearch: z.object({
    range: z.enum(['week', 'month', 'quarter']).optional().catch(undefined),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/analytics/github',
      search: { range: RANGE_OF[search.range ?? 'month'] },
      replace: true,
    });
  },
});
