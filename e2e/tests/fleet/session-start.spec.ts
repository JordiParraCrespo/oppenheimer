import { expect, type Page, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, STUB_REPOSITORIES } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * A new session, from Send to the agent's first answer, on a real runner: one
 * chat that opens with what was sent, whose line under it is all that changes.
 * The regression: the steps of the start, "Loading conversation", "Nothing
 * said yet" and the conversation, each swapped for the next within a second.
 * Every frame is read, since each of them could be on screen for a tenth of
 * one. Each run logs when each state came, in ms after Send.
 */

test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

const PROMPT = 'Fix the empty wallet';
const ANSWER = 'The wallet adds up again.';

/** A `claude` that takes its time, as the real one does: a second to draw, two to write what it was asked, four to answer. */
const SLOW_CLAUDE = `#!/bin/sh
case "$1" in --help|--version) echo '2.1.0 (Claude Code)'; exit 0;; esac
id=''; prev=''
for word in "$@"; do [ "$prev" = '--session-id' ] && id="$word"; prev="$word"; done
sleep 1
echo 'Claude Code'
sleep 1
dir="$HOME/.claude/projects/-w"; mkdir -p "$dir"
line() { printf '{"type":"%s","uuid":"%s","timestamp":"%s","version":"2.1.0","cwd":"%s","message":%s}\\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" "$PWD" "$3" >> "$dir/$id.jsonl"; }
line user u1 '{"role":"user","content":"${PROMPT}"}'
sleep 2
line assistant a1 '{"role":"assistant","model":"claude-opus-5-5","content":[{"type":"text","text":"${ANSWER}"}]}'
exec sh -i
`;

/** What a frame of the session's page shows, kept when it differs from the one before. */
interface Frame {
  at: number;
  /** The states this start used to go through, by the words each is known by. */
  old: string[];
  /** The card of what was sent, by its place on the page; null while it is not there. */
  sentAt: number | null;
  /** The line under it: what the start or the agent is doing, without its clock. */
  line: string | null;
}

const OLD_STATES = ['Starting your session', 'Loading conversation', 'Nothing said yet'];

/** Reads every frame of a session's page from now on, into `window.frames`. */
async function recordFrames(page: Page) {
  await page.addInitScript(
    ({ prompt, oldStates }) => {
      const recorder = window as unknown as { frames: Frame[] };
      recorder.frames = [];
      const top = (element: Element | undefined | null) =>
        element ? Math.round(element.getBoundingClientRect().top) : null;
      const look = () => {
        requestAnimationFrame(look);
        if (!/^\/sessions\/(?!new)/.test(location.pathname)) return;
        const text = document.body.innerText;
        const sent = Array.from(document.querySelectorAll('[data-slot="chat-user-message"]')).find(
          (card) => card.textContent?.includes(prompt),
        );
        const header = document.querySelector('[data-slot="turn-header"]');
        const frame = {
          at: Date.now(),
          old: oldStates.filter((state) => text.includes(state)),
          sentAt: top(sent),
          line: header?.textContent?.replace(/(\d+m )?\d+s/, '').trim() ?? null,
        };
        const last = recorder.frames.at(-1);
        if (last && JSON.stringify({ ...last, at: 0 }) === JSON.stringify({ ...frame, at: 0 })) {
          return;
        }
        recorder.frames.push(frame);
      };
      look();
    },
    { prompt: PROMPT, oldStates: OLD_STATES },
  );
}

test('is one chat from Send to the first answer', async ({ page }) => {
  const { api, user } = await signedUpContext('start');
  await turnOnForEveryone(api, 'session_chat_view');
  await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'start');
  box.host.exec(
    `rm -f "$HOME/bin/claude"; echo ${Buffer.from(SLOW_CLAUDE).toString('base64')} | base64 -d > "$HOME/bin/claude"; chmod +x "$HOME/bin/claude"`,
  );
  await recordFrames(page);
  await signInAs(page, user);
  await page.goto('/sessions/new');
  await page.getByRole('button', { name: 'Host' }).click();
  await page.getByRole('option', { name: new RegExp(box.host.name) }).click();
  await page.getByRole('option', { name: /New worktree/ }).click();
  await page.getByRole('button', { name: 'Repositories' }).click();
  await page.getByRole('option', { name: new RegExp(STUB_REPOSITORIES.mobile.name) }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: /Describe a task/ }).fill(PROMPT);

  const sentAt = Date.now();
  await page.getByRole('button', { name: /send/i }).click();
  await expect(page.getByText(ANSWER)).toBeVisible({ timeout: 60_000 });

  const frames = await page.evaluate(() => (window as unknown as { frames: Frame[] }).frames);
  for (const { at, ...seen } of frames) console.log(at - sentAt, JSON.stringify(seen));

  expect(frames.flatMap(({ old }) => old)).toEqual([]);
  // Once what was sent is there it stays, where it stands: only its own rise
  // into place, a few pixels, moves it.
  const drawn = frames.slice(frames.findIndex((frame) => frame.sentAt !== null));
  expect(drawn.length).toBeGreaterThan(0);
  const places = drawn.map((frame) => frame.sentAt ?? Number.POSITIVE_INFINITY);
  expect(Math.max(...places) - Math.min(...places)).toBeLessThan(10);
  // And the line under it is never missing.
  expect(drawn.filter(({ line }) => !line)).toEqual([]);
});
