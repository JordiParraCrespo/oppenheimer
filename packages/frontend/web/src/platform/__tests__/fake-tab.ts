import { vi } from 'vitest';

/** An address that keeps what it is sent to: jsdom's own neither navigates nor can be redefined. */
function fakeLocation(): Location {
  const unplanned = (method: string) => (): never => {
    throw new Error(`The spec did not plan a call to location.${method}`);
  };
  return {
    ancestorOrigins: window.location.ancestorOrigins,
    hash: '',
    host: '',
    hostname: '',
    href: '',
    origin: '',
    pathname: '',
    port: '',
    protocol: '',
    search: '',
    assign: unplanned('assign'),
    reload: unplanned('reload'),
    replace: unplanned('replace'),
  };
}

/** What `window.open` answers: a window with an opener to cut, an address to send and a close to see. */
export function fakeTab() {
  const own: Window = window;
  return { ...own, opener: own, location: fakeLocation(), close: vi.fn() };
}
