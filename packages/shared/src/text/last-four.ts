/** The last four characters of a secret: what a person tells two stored ones apart by. */
export function lastFourOf(secret: string): string {
  return secret.slice(-4);
}
