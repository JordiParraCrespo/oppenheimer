/** The last four characters of a key, a token or an account's id, or all of a shorter one: what a person tells two stored ones apart by. */
export function lastFourOf(text: string): string {
  return text.slice(-4);
}
