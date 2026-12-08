import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * Analytics' project, in the address and shared by every tab that takes one:
 * changing it keeps the tab, the range and the tab's own search, and takes a
 * long list back to its first page. Every project leaves the address plain.
 * `replace` is for a correction the reader did not ask for (a project that is
 * gone), which Back should not return to.
 */
export function useAnalyticsProject() {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate();
  return {
    projectId: search.project,
    setProject: (next: string | undefined, options?: { replace?: boolean }) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          project: next,
          page: undefined,
        }),
        replace: options?.replace,
      }),
  };
}
