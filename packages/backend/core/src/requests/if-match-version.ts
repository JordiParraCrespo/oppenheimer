/** The version that `If-Match: 3` or `If-Match: "3"` names; anything else names none. */
export function ifMatchVersion(header: string | undefined): number | null {
  const version = Number(header?.trim().replace(/^"|"$/g, ''));
  return Number.isInteger(version) && version >= 1 ? version : null;
}
