import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { pairedHosts } from '../../support/fleet';
import { appendTranscript, transcriptEntry as entry } from '../../support/session-chat';
import { connectInstallation, createSession } from '../../support/sessions';

/**
 * A session's conversation read with no browser attached, the way a bot,
 * `opp` and MCP read it (`GET /v1/sessions/{id}/transcript`), on a real
 * runner. The regression: a Claude Code reply over the chat view's 24 KB cut
 * reached them cut there, so a long report never arrived whole. The runner
 * now sends it in pieces and the API joins them, redacting the whole text.
 */
test.describe.configure({ timeout: 180_000 });

test('a long Claude Code reply reads whole off its host, redacted, in one part', async () => {
  const { api } = await signedUpContext('fleettranscript');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'transcript');
  const sessionId = await createSession(api, box.id, installationId);

  const secret = `ghp_${'Q'.repeat(36)}`;
  const reply = `${'Informe: el niño comió piña 🍍, 日本語のテキスト 🧪; '.repeat(800)}key ${secret}. Last step: rotate the SFTP credentials ✓`;
  expect(Buffer.byteLength(reply)).toBeGreaterThan(48 * 1024);
  appendTranscript(box.host, sessionId, [
    entry('user', 'u1', 'Write the full report'),
    entry('assistant', 'a1', [{ type: 'text', text: reply }]),
    entry('assistant', 'a2', [{ type: 'text', text: 'Done.' }]),
  ]);

  const read = async () => {
    const response = await api.get(`/api/v1/sessions/${sessionId}/transcript?from=start`);
    expect(response.status()).toBe(200);
    return response.json();
  };
  // The runner finds the file once the session's agent is up.
  await expect.poll(async () => (await read()).entries.length, { timeout: 120_000 }).toBe(3);

  const page = await read();
  expect(page.entries.map((each: { id: string }) => each.id)).toEqual(['u1', 'a1', 'a2']);
  expect(page.entries[1].parts).toEqual([
    expect.objectContaining({
      kind: 'text',
      truncated: false,
      text: reply.replace(secret, '[redacted]'),
    }),
  ]);
  expect(page).toMatchObject({ status: 'complete', redactions: 1, dropped: 0 });
  expect(typeof page.startCursor).toBe('string');
});
