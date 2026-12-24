const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const base = require('./builder.cjs');

function endpoint(name) {
  const url = URL.parse(process.env[name]);
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`Set ${name} to an HTTPS URL without credentials, query or fragment`);
  }
  return url.href;
}

module.exports = () => {
  if (
    process.platform === 'darwin' &&
    !process.env.APPLE_KEYCHAIN_PROFILE &&
    !process.env.APPLE_ID &&
    !process.env.APPLE_API_KEY
  ) {
    throw new Error('Configure Apple notarization credentials before building a release');
  }
  return {
    ...base,
    // The builder can run this hook even when it skipped signing.
    afterSign({ electronPlatformName, appOutDir }) {
      if (electronPlatformName !== 'darwin') return;
      if (process.platform !== 'darwin') throw new Error('Sign macOS releases on a Mac');
      const bundle = join(appOutDir, `${base.productName}.app`);
      execFileSync('codesign', ['--verify', '--deep', '--strict', bundle]);
      execFileSync('xcrun', ['stapler', 'validate', bundle]);
    },
    forceCodeSigning: true,
    mac: { ...base.mac, type: 'distribution', notarize: true },
    extraMetadata: { consoleUrl: endpoint('OPPENHEIMER_CONSOLE_URL') },
    publish: { provider: 'generic', url: endpoint('OPPENHEIMER_UPDATE_URL') },
  };
};
