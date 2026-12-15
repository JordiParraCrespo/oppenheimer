function destination(url, origin) {
  const target = URL.parse(url);
  if (!target || !['https:', 'http:'].includes(target.protocol)) return 'block';
  return target.origin === origin ? 'console' : 'browser';
}

module.exports = { destination };
