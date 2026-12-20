/** One page of a listing, and how many rows the filter keeps across every page. */
export interface ListingPage<T> {
  items: T[];
  total: number;
}

/**
 * A page of a listing GitHub answers whole: it searches neither an
 * installation's repositories nor a repository's branches, so the API reads
 * the listing once (cached) and cuts the page here. `q` keeps the rows whose
 * text holds it, case-insensitive and literally.
 */
export function listingPageOf<T>(
  rows: readonly T[],
  textOf: (row: T) => string,
  query: { q?: string; page: number; limit: number },
): ListingPage<T> {
  const term = query.q?.trim().toLowerCase();
  const kept = term ? rows.filter((row) => textOf(row).toLowerCase().includes(term)) : rows;
  const start = (query.page - 1) * query.limit;
  return { items: kept.slice(start, start + query.limit), total: kept.length };
}

/** The default branch first, so the first page always offers it; the rest keep GitHub's order. */
export function defaultBranchFirst<T extends { name: string }>(
  branches: readonly T[],
  defaultBranch: string,
): T[] {
  const found = branches.find((branch) => branch.name === defaultBranch);
  return found ? [found, ...branches.filter((branch) => branch !== found)] : [...branches];
}
