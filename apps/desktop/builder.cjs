const entitlements = 'packaging/entitlements.mac.plist';

module.exports = {
  appId: 'com.oppenheimer.console',
  productName: 'Oppenheimer',
  executableName: 'Oppenheimer',
  // One name per target, so scripts/desktop/manifest.mjs can tell them apart.
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  extraResources: ['en', 'es'].map((locale) => ({
    from: `../../packages/translations/${locale}/desktop.json`,
    to: `translations/${locale}/desktop.json`,
  })),
  // Nothing here is native. Rebuilding would run npm inside the pnpm workspace.
  npmRebuild: false,
  files: ['src/**'],
  icon: '../runner/packaging/macos/AppIcon.png',
  mac: {
    target: ['dmg', 'zip'],
    hardenedRuntime: true,
    entitlements,
    entitlementsInherit: entitlements,
  },
  linux: { target: 'AppImage', category: 'Development' },
  publish: null,
};
