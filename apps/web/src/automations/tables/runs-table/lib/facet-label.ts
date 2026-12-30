/** What a facet's token says: `all` while nothing is picked, else the pick's name, or why it has none yet. */
export function facetLabel(
  pick: { data?: { name: string }; isError: boolean } | null,
  all: string,
  unread: string,
): string {
  if (!pick) return all;
  if (pick.data) return pick.data.name;
  return pick.isError ? unread : '…';
}
