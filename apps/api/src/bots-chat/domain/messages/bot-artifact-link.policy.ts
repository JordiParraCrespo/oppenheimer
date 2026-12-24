/**
 * An artifact's public link on the console, `/a/<slug>`: what a bot hands
 * the person once a share is approved. Anyone who has it reads the page.
 */
export function artifactShareLink(frontendUrl: string, shareSlug: string): string {
  return new URL(`/a/${encodeURIComponent(shareSlug)}`, frontendUrl).toString();
}
