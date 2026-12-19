// Download in the background. Restart only after the user can save their work.
function startUpdates(updater, dialog, copy) {
  updater.autoInstallOnAppQuit = false;
  updater.on('error', () => console.warn('Oppenheimer update failed'));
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
  return setInterval(check, 6 * 60 * 60 * 1000).unref();
}

module.exports = { startUpdates };
