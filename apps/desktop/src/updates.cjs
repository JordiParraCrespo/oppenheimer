// Download in the background. Restart only after the user can save their work.
function startUpdates(updater, dialog) {
  updater.autoInstallOnAppQuit = false;
  updater.on('error', () => console.warn('Oppenheimer update failed'));
  updater.on('update-downloaded', async ({ version }) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: `Oppenheimer ${version} is ready`,
      detail: 'Restarting closes all console windows. Save your work first.',
      buttons: ['Restart and install', 'Later'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response === 0) updater.quitAndInstall();
  });
  // An offline launch should never prevent access to the console.
  const check = () => updater.checkForUpdates().catch(() => {});
  void check();
  return setInterval(check, 6 * 60 * 60 * 1000).unref();
}

module.exports = { startUpdates };
