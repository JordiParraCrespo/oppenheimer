import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * The page of the long list on the screen in view, in the address (`?page=`),
 * so a page is a link someone can send. Turning a page keeps the scroll where
 * the pager is, and page one leaves the address plain.
 */
export function useSearchPage() {
  const search = useSearch({ strict: false }) as { page?: number };
  const navigate = useNavigate();
  return {
    page: search.page ?? 1,
    setPage: (next: number) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          page: next > 1 ? next : undefined,
        }),
        resetScroll: false,
      }),
  };
}
