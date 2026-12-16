module.exports = {
  appId: 'com.oppenheimer.console',
  productName: 'Oppenheimer',
  executableName: 'Oppenheimer',
  files: ['src/**'],
  icon: '../runner/packaging/macos/AppIcon.png',
  mac: { target: ['dmg', 'zip'], hardenedRuntime: true },
  win: { target: 'nsis' },
  nsis: { oneClick: false, perMachine: false },
  publish: null,
};
