import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { expect, test } from '@playwright/test';
import { API_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';

/**
 * A large download through a session's preview arrives whole, every time, on
 * a real runner. The port's app answers and closes; the runner's tunnel then
 * closes the attachment. When that `attachment.closed` overtook the tunnel's
 * last frames still queued on the link, the control plane forgot the
 * attachment and dropped them, and about half the downloads stalled a few
 * hundred KB short of their `Content-Length`.
 */
test.describe.configure({ timeout: 240_000 });

const FILE_BYTES = 3_000_000;
const DOWNLOADS = 8;

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** One request to the preview origin, on the loopback, naming its host; fails after `timeoutMs`. */
function get(previewUrl: URL, path: string, cookie: string | undefined, timeoutMs: number) {
  return new Promise<Answer>((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: previewUrl.port,
        path,
        headers: { host: previewUrl.host, ...(cookie ? { cookie } : {}) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`${path}: no byte for ${timeoutMs} ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

test('a large download through a preview arrives whole every time', async () => {
  const capabilities = (await fetch(`${API_URL}/api/v1/health/capabilities`).then((r) =>
    r.json(),
  )) as Record<string, unknown>;
  test.skip(!JSON.stringify(capabilities).includes('"session_previews":true'), 'previews are off');

  const { api } = await signedUpContext('previewdl');
  await turnOnForEveryone(api, 'session_browser_preview');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'previewdl');
  const sessionId = await createSession(api, box.id, installationId);
  await waitForLifecycle(api, sessionId, 'open');

  // A file server in a window of the session's own tmux, so its port is the session's.
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const dir = box.host.exec('mktemp -d').trim();
  box.host.exec(`head -c ${FILE_BYTES} /dev/urandom > ${dir}/big.bin`);
  const expected = box.host.exec(`sha256sum ${dir}/big.bin`).split(' ')[0];
  box.host.exec(
    `tmux -L oppenheimer new-window -d -t opp-${sessionId} "cd ${dir} && python3 -m http.server ${port} --bind 127.0.0.1"`,
  );
  await expect
    .poll(
      async () => {
        const response = await api.get(`/api/v1/sessions/${sessionId}/ports`);
        return (await response.text()).includes(`"port":${port}`);
      },
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe(true);

  const issued = await api.post(`/api/v1/sessions/${sessionId}/previews`, { data: { port } });
  expect(issued.status(), await issued.text()).toBe(201);
  const enter = new URL(((await issued.json()) as { url: string }).url);
  const redeemed = await get(enter, `${enter.pathname}${enter.search}`, undefined, 10_000);
  expect(redeemed.status).toBe(302);
  const setCookie = redeemed.headers['set-cookie'];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(';')[0];
  expect(cookie).toBeTruthy();

  for (let i = 0; i < DOWNLOADS; i++) {
    const answer = await get(enter, '/big.bin', cookie, 15_000);
    expect(answer.status).toBe(200);
    expect(answer.body.length, `download ${i + 1}`).toBe(FILE_BYTES);
    expect(createHash('sha256').update(answer.body).digest('hex')).toBe(expected);
  }
});
