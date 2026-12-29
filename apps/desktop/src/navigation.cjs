function destination(url, origin) {
  const target = URL.parse(url);
  if (!target || !['https:', 'http:'].includes(target.protocol)) return 'block';
  return target.origin === origin ? 'console' : 'browser';
}

function isProviderLogin(from, to) {
  if (!['/login', '/register'].includes(URL.parse(from)?.pathname)) return false;
  const url = URL.parse(to);
  return (
    url?.hostname === 'accounts.google.com' ||
    (url?.hostname === 'github.com' && url.pathname === '/login/oauth/authorize')
  );
}

// What a page inside the console may do: copying and going full screen, as in a
// browser. Reading the clipboard, the microphone and the rest stay out of reach:
// a session's preview is whatever code that session wrote.
const EMBEDDED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

/** Whether a page gets a web permission. Electron grants every one unless told otherwise. */
function isPermitted(permission, { isMainFrame, requestingUrl }, origin) {
  if (isMainFrame && destination(requestingUrl ?? '', origin) === 'console') return true;
  return EMBEDDED_PERMISSIONS.has(permission);
}

module.exports = { destination, isPermitted, isProviderLogin };
