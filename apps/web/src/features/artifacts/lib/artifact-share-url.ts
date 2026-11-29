/** A shared page's public address on this console: `/a/<slug>`, the route that reads it. */
export function artifactShareUrl(shareSlug: string): string {
  return new URL(`/a/${encodeURIComponent(shareSlug)}`, window.location.origin).toString();
}
