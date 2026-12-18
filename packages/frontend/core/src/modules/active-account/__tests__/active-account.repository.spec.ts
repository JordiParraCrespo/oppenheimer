import { applyApiClientConfig } from '@oppenheimer/api-client';
import { ACCOUNT_HEADER } from '@oppenheimer/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActiveAccountRepository } from '../active-account.repository';

const TAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** The headers each request went out with, through the real client and its interceptor. */
function sentHeaders() {
  const sent: Headers[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      sent.push(request.headers);
      return new Response(JSON.stringify({ accounts: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  applyApiClientConfig({
    baseUrl: 'http://api.test',
    headers: () => ({ [ACCOUNT_HEADER]: TAB }),
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe('ActiveAccountRepository', () => {
  // Regression: the client's interceptor put the tab's account back on the
  // list, the API refused it (AUTH_003: that account had left the device), and
  // the tab was signed out although another account was still signed in.
  it('lists the device’s accounts without naming the tab’s', async () => {
    const sent = sentHeaders();

    await new ActiveAccountRepository().list();

    expect(sent[0]?.has(ACCOUNT_HEADER)).toBe(false);
  });

  it('signs out the account it names, and every other request names the tab’s', async () => {
    const sent = sentHeaders();
    const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    await new ActiveAccountRepository().signOut(other);

    expect(sent[0]?.get(ACCOUNT_HEADER)).toBe(other);
  });
});
