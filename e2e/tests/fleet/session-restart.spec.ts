import { expect, type Page, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { type FleetHost, pairedHosts } from '../../support/fleet';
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

/** A `claude` that writes down one exchange when it is new, and takes a second to draw, also when it resumes. */
const CLAUDE = `#!/bin/sh
case "$1" in --help|--version) echo '2.1.0 (Claude Code)'; exit 0;; esac
id=''; prev=''
for word in "$@"; do [ "$prev" = '--session-id' ] && id="$word"; prev="$word"; done
sleep 1
echo 'Claude Code'
if [ -n "$id" ]; then
  dir="$HOME/.claude/projects/-w"; mkdir -p "$dir"
  line() { printf '{"type":"%s","uuid":"%s","timestamp":"%s","message":%s}\\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" "$3" >> "$dir/$id.jsonl"; }
  line user u1 '{"role":"user","content":"${PROMPT}"}'
  line assistant a1 '{"role":"assistant","model":"claude-opus-5-6","content":[{"type":"text","text":"It adds up again."}]}'
fi
exec sh -i
`;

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
    const waits = Array.from(document.querySelectorAll('[role="status"][aria-busy="true"]'));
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
  const since = shown.filter(({ at }) => at >= from);
  for (const { at, what } of since) console.log(at - from, what);
  return since.map(({ what }) => what);
}

function installClaude(host: FleetHost) {
  const script = Buffer.from(CLAUDE).toString('base64');
  host.exec(
    `rm -f "$HOME/bin/claude"; echo ${script} | base64 -d > "$HOME/bin/claude"; chmod +x "$HOME/bin/claude"`,
  );
}

test('is one skeleton from Restart, and from opening it, to its conversation', async ({ page }) => {
  const { api, user } = await signedUpContext('restart');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'restart');
  installClaude(box.host);
  const id = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, id, 'open');
  await page.addInitScript(recordShown, { prompt: PROMPT });
  await signInAs(page, user);
  await page.goto(`/sessions/${id}`);
  const conversation = page.locator('[data-slot="chat-user-message"]', { hasText: PROMPT });
  await expect(conversation).toBeVisible({ timeout: 60_000 });

  // Stopped under the reader, who presses Restart.
  await api.post(`/api/v1/sessions/${id}/stop`);
  const restart = page.getByRole('button', { name: 'Restart' });
  await expect(restart).toBeVisible({ timeout: 30_000 });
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
