/** A shared page's public address on this console: `/a/<slug>`, the route that reads it. */
export function artifactShareUrl(shareSlug: string): string {
  return new URL(`/a/${encodeURIComponent(shareSlug)}`, window.location.origin).toString();
}

/** A page's own console address, which opens only for the person signed in to its workspace. */
export function artifactPageUrl(artifactId: string): string {
  return new URL(
    `/plan/artifacts/${encodeURIComponent(artifactId)}`,
    window.location.origin,
  ).toString();
}
