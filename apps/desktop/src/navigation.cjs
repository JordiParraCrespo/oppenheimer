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

module.exports = { destination, isProviderLogin };
