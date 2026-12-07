import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * Analytics' project filter, in the address beside the range: a project's id,
 * or none for the whole workspace. Every tab that has a project reads it.
 */
export function useAnalyticsProject() {
  const search = useSearch({ strict: false });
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
