/** An organization's metadata, from the JSON text Better Auth keeps it as; text that is no JSON reads as none. */
export function organizationMetadataOf(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}
