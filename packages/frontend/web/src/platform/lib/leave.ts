/**
 * Leaves this page for `url`, as following a link would. The one way the
 * kit sends this tab elsewhere, so a spec observes the departure by mocking
 * this module: a browser's `location` cannot be redefined, and neither can
 * jsdom's. `replace` leaves no way Back here, for a page whose address works once.
 */
export function leaveFor(url: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) window.location.replace(url);
  else window.location.assign(url);
}
