/**
 * The GitHub user ids a person acts as, as strings, each once: the account
 * they connected (`grantUserId`, absent when none) and the one behind each
 * of their tokens.
 */
export function githubUserIdsOf(
  grantUserId: number | null,
  tokens: readonly { githubUserId: number | null }[],
): string[] {
  const ids = [grantUserId, ...tokens.map((token) => token.githubUserId)];
  return [...new Set(ids.filter((id): id is number => id !== null).map(String))];
}
