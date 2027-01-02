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

/**
 * The one account a person is known by: the one they connected, and without
 * it the one of their oldest token (`tokens` come oldest first). Another
 * token may be of an account they share, so it does not speak for them.
 */
export function githubAccountIdOf(
  grantUserId: number | null,
  tokens: readonly { githubUserId: number | null }[],
): string | null {
  const id = grantUserId ?? tokens[0]?.githubUserId ?? null;
  return id === null ? null : String(id);
}
