import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * The project Analytics is narrowed to, in the address and shared by the tabs
 * that take one; `undefined` for every project, which leaves the address plain.
 */
export function useAnalyticsProject() {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate();
  return {
    projectId: search.project,
    setProject: (next: string | undefined) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({ ...previous, project: next }),
      }),
  };
}
