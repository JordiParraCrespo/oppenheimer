import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, createProject, waitForLifecycle } from '../../support/sessions';
import { pickDialogProject, signInAs } from '../../support/web';

/**
 * A task's Start session in a folder the host already has, from the console to
 * a real runner: Folder on host in the repository chip brings the folder chip,
 * whose picker lists the host's folders through its runner, and the session
 * opens in the folder picked. Needs the console on `WEB_URL`.
 */
test.describe.configure({ timeout: 240_000 });
test.use({ baseURL: WEB_URL });

test('a task starts a session in a folder picked on the host', async ({ page }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleettaskfolder');
  const [box] = await pairedHosts(api, 1, 'task-folder');
  const home = box.host.exec('echo $HOME');
  const folder = `${home}/code/atlas`;
  box.host.exec(`mkdir -p ${folder}/apps && git -C ${folder} init -q -b port-121`);
  const installationId = await connectInstallation(api);
  await createProject(api, installationId, 'Atlas');

  await signInAs(page, user);
  await page.goto('/plan');
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'New task' });
  await editor.getByLabel('Title').fill('Tidy the atlas folder');
  await pickDialogProject(page, editor, 'Atlas');
  await editor.getByRole('button', { name: 'Add task' }).click();

  const card = page.locator('[data-slot="task-card"]').filter({ hasText: 'Tidy the atlas folder' });
  await card.hover();
  await card.getByRole('button', { name: 'Start session' }).click();
  const start = page.getByRole('dialog', { name: 'Start session' });
  await start.getByRole('button', { name: 'Where it runs' }).click();
  // The host's own row, not the Claude Code cloud it can start.
  await page.getByRole('option', { name: new RegExp(`^${box.host.name}(?! ·)`) }).click();

  // Folder on host: the folder chip opens on the host's home, `~`.
  await start.getByRole('button', { name: 'Repository' }).click();
  await page.getByRole('option', { name: /Folder on host/ }).click();
  await expect(start.getByRole('button', { name: 'Folder', exact: true })).toContainText('~');

  // The picker lists the host's folders through its runner.
  await start.getByRole('button', { name: 'Folder', exact: true }).click();
  await page.getByRole('option', { name: /^code/ }).click();
  await expect(page.getByRole('option', { name: /atlas/ })).toContainText('port-121');
  await page.getByRole('combobox', { name: 'Folder path' }).fill('~/code/atlas/');
  await page.getByRole('button', { name: 'Use atlas' }).click();
  await expect(start.getByRole('button', { name: 'Folder', exact: true })).toContainText(
    '~/…/atlas',
  );

  await start.getByRole('button', { name: 'Start session' }).click();
  await expect(start).toBeHidden({ timeout: 30_000 });

  const listed = (await (await api.get('/api/v1/sessions')).json()) as {
    data: { id: string; place: string; folderPath: string | null }[];
  };
  const session = listed.data.find((row) => row.folderPath === folder);
  expect(session).toMatchObject({ place: 'folder', folderPath: folder });
  await waitForLifecycle(api, session?.id as string, 'open');
});
