const { SignedReleases } = require('./releases.cjs');

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

// Download in the background. Restart only after the user can save their work.
function startUpdates(updater, dialog, copy, source) {
  updater.setFeedURL({ provider: 'custom', updateProvider: SignedReleases, source });
  // No block maps are published, so a partial download could only fail first.
  updater.disableDifferentialDownload = true;
  updater.autoInstallOnAppQuit = false;
  updater.on('error', (error) => console.warn(`Oppenheimer update failed: ${error.message}`));
  updater.on('update-downloaded', async ({ version }) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: copy.ready.replace('{{version}}', version),
      detail: copy.restartWarning,
      buttons: [copy.restart, copy.later],
      defaultId: 1,
      cancelId: 1,
    });
    if (response === 0) updater.quitAndInstall();
  });
  // An offline launch should never prevent access to the console.
  const check = () =>
    updater
      .checkForUpdates()
      .then((result) => result?.downloadPromise)
      .catch(() => {});
  void check();
  return setInterval(check, CHECK_EVERY_MS).unref();
}

module.exports = { startUpdates };
