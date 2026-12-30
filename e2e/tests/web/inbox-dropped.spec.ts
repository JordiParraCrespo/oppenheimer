import { expect, test } from '@playwright/test';
import { query } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';
import { WhatsappRunner } from '../../support/whatsapp-runner';

/**
 * A linked number or a Gmail account that drops is said in the Inbox, against
 * the real control plane. The number's host reports the drop over its link, so
 * the first case breaks if any step between the runner's report and an Inbox
 * already open (the event, the stream, the refetch, the count) is lost. Gmail's
 * refusal comes from Google, which no stack has, so its row is written as the
 * API leaves it once refused (`apps/api/src/mail` holds that part).
 */

test('a WhatsApp number that drops lands in the open Inbox, and leaves once it is back', async ({
  page,
}) => {
  const owner = await provisionedUser('wadrop');
  const runner = await WhatsappRunner.pair(owner.api, `whatsapp-drop-${Date.now()}`);
  const linked = await owner.api.post('/api/v1/whatsapp/accounts', {
    data: { hostId: runner.hostId, label: 'Shop' },
  });
  expect(linked.status(), await linked.text()).toBe(201);
  const { id } = (await linked.json()) as { id: string };
  const standing = async () =>
    (await query<{ status: string }>('SELECT status FROM whatsapp_account WHERE id = $1', [id]))[0]
      ?.status;
  await expect.poll(standing).toBe('connected');

  await signInAs(page, owner.user);
  await expect(page.getByText("You're all caught up", { exact: true })).toBeVisible();
  // The stream is up before the drop, so nothing but the event can bring it in.
  await page.waitForTimeout(1_000);

  runner.reportState('unlinked');
  const row = page.getByRole('link', { name: /Shop disconnected from WhatsApp/ });
  // Well under the Inbox's own poll.
  await expect(row).toBeVisible({ timeout: 8_000 });
  const message = page.locator('[data-slot="inbox-message"]');
  await expect(message.getByText(runner.number)).toBeVisible();
  await expect(message.getByRole('link', { name: 'Pair again in Settings' })).toHaveAttribute(
    'href',
    '/settings/whatsapp',
  );

  runner.reportState('connected');
  await expect(row).toHaveCount(0, { timeout: 8_000 });
  await expect(page.getByText("You're all caught up", { exact: true })).toBeVisible();

  runner.close();
  await owner.api.dispose();
});

test('a Gmail account Google refuses lands in the Inbox with Reconnect for that account', async ({
  page,
}) => {
  const owner = await provisionedUser('gmaildrop');
  const [connection] = await query<{ id: string }>(
    `INSERT INTO gmail_connection ("organizationId", "userId", "googleSubject", "accountEmail",
                                   label, "refreshTokenSealed", status, "disconnectedAt")
     VALUES ($1, $2, $3, 'ana@acme.test', 'Work', '\\x00', 'revoked', now() - interval '5 minutes')
     RETURNING id`,
    [owner.organizationId, owner.userId, `e2e-${owner.userId}`],
  );
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/mail/gmail')) {
      asked.push(`${request.url()} ${request.postData() ?? ''}`);
    }
  });

  await signInAs(page, owner.user);
  await expect(page.getByRole('link', { name: /Work disconnected from Gmail/ })).toBeVisible();
  const message = page.locator('[data-slot="inbox-message"]');
  await expect(message.getByText('ana@acme.test')).toBeVisible();
  await message.getByRole('button', { name: 'Reconnect' }).click();
  await expect.poll(() => asked.join('\n')).toContain(connection?.id ?? 'no connection');
  await owner.api.dispose();
});
