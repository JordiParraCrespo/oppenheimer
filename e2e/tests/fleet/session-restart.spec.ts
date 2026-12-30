import { expect, type Page, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { pairedHosts } from '../../support/fleet';
import { appendTranscript, transcriptEntry } from '../../support/session-chat';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * A stopped session on its way back, on a real runner: from Restart, or from
 * opening it, one skeleton stands until its conversation does. The regression:
 * the stopped page with a busy button, then "Loading conversation" with an
 * icon and a sentence, then the conversation. Every frame is read. Each run
 * logs when each state came, in ms after the press or the visit.
 */

test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

const PROMPT = 'Fix the empty wallet';

type Shown = 'stopped' | 'skeleton' | 'conversation' | 'nothing';

/** Reads what every frame of the session's page shows from now on, into `window.shown`. */
function recordShown({ prompt }: { prompt: string }) {
  const recorder = window as unknown as { shown: { at: number; what: Shown }[] };
  recorder.shown = [];
  const visible = (element: Element) => element.checkVisibility();
  const whatShows = (): Shown => {
    const cards = Array.from(document.querySelectorAll('[data-slot="chat-user-message"]'));
    if (cards.some((card) => visible(card) && card.textContent?.includes(prompt))) {
      return 'conversation';
    }
    if (document.body.innerText.includes('This session has stopped')) return 'stopped';
    const waits = Array.from(document.querySelectorAll('[data-slot="chat-loading"]'));
    return waits.some(visible) ? 'skeleton' : 'nothing';
  };
  const look = () => {
    requestAnimationFrame(look);
    if (!document.body || !/^\/sessions\/(?!new)/.test(location.pathname)) return;
    const what = whatShows();
    if (recorder.shown.at(-1)?.what !== what) recorder.shown.push({ at: Date.now(), what });
  };
  look();
}

/** What showed since `from`, in order, each logged with its time. */
async function shownSince(page: Page, from: number): Promise<Shown[]> {
  const shown = await page.evaluate(
    () => (window as unknown as { shown: { at: number; what: Shown }[] }).shown,
  );
  const since = shown.filter(({ at }) => at > from);
  for (const { at, what } of since) console.log(at - from, what);
  return since.map(({ what }) => what);
}

test('is one skeleton from Restart, and from opening it, to its conversation', async ({ page }) => {
  const { api, user } = await signedUpContext('restart');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'restart');
  const id = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, id, 'open');
  appendTranscript(box.host, id, [
    transcriptEntry('user', 'u1', PROMPT),
    transcriptEntry('assistant', 'a1', [{ type: 'text', text: 'It adds up again.' }]),
  ]);
  await page.addInitScript(recordShown, { prompt: PROMPT });
  await signInAs(page, user);
  await page.goto(`/sessions/${id}`);
  const conversation = page.locator('[data-slot="chat-user-message"]', { hasText: PROMPT });
  await expect(conversation).toBeVisible({ timeout: 60_000 });

  // Stopped under the reader, who presses Restart.
  await api.post(`/api/v1/sessions/${id}/stop`);
  const restart = page.getByRole('button', { name: 'Restart' });
  await expect(restart).toBeVisible({ timeout: 30_000 });
  // Read by a frame before the press, so it does not count as shown after it.
  await page.waitForFunction(
    () => (window as unknown as { shown: { what: Shown }[] }).shown.at(-1)?.what === 'stopped',
  );
  const pressed = Date.now();
  await restart.click();
  await expect(conversation).toBeVisible({ timeout: 60_000 });
  // The tab kept the conversation, so nothing at all has to stand for it.
  expect((await shownSince(page, pressed)).filter((what) => what !== 'skeleton')).toEqual([
    'conversation',
  ]);

  // Stopped again, and opened in a tab that has read none of it.
  await waitForLifecycle(api, id, 'open');
  await api.post(`/api/v1/sessions/${id}/stop`);
  await expect(restart).toBeVisible({ timeout: 30_000 });
  const opened = Date.now();
  await page.goto(`/sessions/${id}`);
  await expect(conversation).toBeVisible({ timeout: 60_000 });
  const shown = await shownSince(page, opened);
  expect(shown.slice(shown.indexOf('skeleton'))).toEqual(['skeleton', 'conversation']);
  expect(shown).not.toContain('stopped');
});
