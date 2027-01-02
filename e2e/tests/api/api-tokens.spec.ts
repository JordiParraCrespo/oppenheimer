import { type APIRequestContext, expect, test } from '@playwright/test';
import { API_URL } from '../../playwright.config';
import { getSession, newContext, signedUpContext, signIn } from '../../support/auth';

/**
 * Mints a token for the signed-in caller and returns the one-time secret.
 *
 * Minting is deliberately throttled to 10 a minute for each caller, so a test that
 * mints many can outpace the limiter through no fault of the code under test. Waiting
 * out a 429 keeps the suite testing authorization rather than the rate limiter — which
 * has its own test.
 */
async function mintToken(
  api: APIRequestContext,
  scopes: string[],
  name = 'e2e token',
): Promise<{ status: number; secret?: string; id?: string; body: unknown }> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await api.post('/api/v1/tokens', {
      data: { name, scopes },
      failOnStatusCode: false,
    });
    if (response.status() === 429 && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      continue;
    }
    const body = await response.json().catch(() => ({}));
    return {
      status: response.status(),
      secret: (body as { token?: string }).token,
      id: (body as { id?: string }).id,
      body,
    };
  }
}

async function tokenContext(secret: string): Promise<APIRequestContext> {
  const { request } = await import('@playwright/test');
  return request.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: {
      Authorization: `Bearer ${secret}`,
      Origin: 'http://localhost:3000',
    },
  });
}

test.describe('API tokens', () => {
  test('a user can mint a token and use it as a bearer credential', async () => {
    const { api, user } = await signedUpContext('token', { verified: true });

    const minted = await mintToken(api, ['profile:read']);
    expect(minted.status, JSON.stringify(minted.body)).toBe(201);
    expect(minted.secret, 'the secret is returned exactly once').toBeTruthy();

    const asToken = await tokenContext(minted.secret as string);
    const me = await asToken.get('/api/v1/users/me', {
      failOnStatusCode: false,
    });

    expect(me.status()).toBe(200);
    expect((await me.json()).email).toBe(user.email);
  });

  test('a token is refused on a route outside its scopes', async () => {
    const { api } = await signedUpContext('narrowscope', { verified: true });
    const minted = await mintToken(api, ['profile:read'], 'read only');
    test.skip(minted.status !== 201, `could not mint: ${JSON.stringify(minted.body)}`);

    const asToken = await tokenContext(minted.secret as string);
    const write = await asToken.patch('/api/v1/users/me', {
      data: { firstName: 'Nope' },
      failOnStatusCode: false,
    });

    expect(write.status(), 'a read-only token must not write').toBeGreaterThanOrEqual(400);
  });

  test('a revoked token stops working', async () => {
    const { api } = await signedUpContext('revoketoken', { verified: true });
    const minted = await mintToken(api, ['profile:read'], 'to be revoked');
    test.skip(minted.status !== 201, `could not mint: ${JSON.stringify(minted.body)}`);
    const asToken = await tokenContext(minted.secret as string);
    expect((await asToken.get('/api/v1/users/me', { failOnStatusCode: false })).status()).toBe(200);

    const revoked = await api.delete(`/api/v1/tokens/${minted.id}`, {
      failOnStatusCode: false,
    });
    expect(revoked.status()).toBeLessThan(300);

    await expect
      .poll(
        async () => (await asToken.get('/api/v1/users/me', { failOnStatusCode: false })).status(),
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(400);
  });

  test('a made-up token is refused', async () => {
    const asToken = await tokenContext('oppenheimer_pat_totally_made_up_secret');

    const response = await asToken.get('/api/v1/users/me', {
      failOnStatusCode: false,
    });

    expect(response.status()).toBe(401);
  });

  test('an anonymous caller cannot mint a token', async () => {
    const api = await newContext();

    const minted = await mintToken(api, ['profile:read']);

    expect(minted.status).toBe(401);
  });

  test("a user cannot list another user's tokens", async () => {
    const { api: victim } = await signedUpContext('tokenvictim', { verified: true });
    expect((await mintToken(victim, ['profile:read'], 'victim token')).status).toBe(201);
    const { api: attacker } = await signedUpContext('tokenattacker', { verified: true });
    expect((await mintToken(attacker, ['profile:read'], 'attacker token')).status).toBe(201);

    const response = await attacker.get('/api/v1/tokens', {
      failOnStatusCode: false,
    });

    expect(response.status()).toBe(200);
    const body = await response.json();
    const rows = Array.isArray(body) ? body : (body.data ?? []);
    const names = rows.map((row: { name?: string }) => row.name);
    expect(names).toContain('attacker token');
    expect(names).not.toContain('victim token');
  });
});

test.describe('API token scope ceiling', () => {
  test('a default user cannot mint a token with platform User permissions', async () => {
    const { api } = await signedUpContext('overscope', { verified: true });
    const minted = await mintToken(api, ['users:write'], 'unavailable platform scope');
    expect(minted.status).toBe(403);
  });
});

test.describe('A token pinned to one organization', () => {
  // What breaks this: a route that names a workspace by its id alone, where
  // nothing but the credential's pin says which organizations it is for.
  test('reaches no workspace or invitation of another one by its id, and keeps its own', async () => {
    const { api, user } = await signedUpContext('pinnedtoken', { verified: true });
    const { session, user: owner } = (await (await getSession(api)).json()) as {
      session: { activeOrganizationId: string };
      user: { id: string };
    };
    const pinnedTo = session.activeOrganizationId;
    const created = await api.post('/api/v1/organizations', { data: { name: 'Other' } });
    expect(created.status(), await created.text()).toBe(201);
    const other = ((await created.json()) as { id: string }).id;
    const workspaceIn = async (organizationId: string) => {
      const response = await api.post('/api/v1/workspaces', {
        data: { name: 'Before', organizationId },
      });
      expect(response.status(), await response.text()).toBe(201);
      return `/api/v1/workspaces/${((await response.json()) as { id: string }).id}`;
    };
    const [inside, outside] = [await workspaceIn(pinnedTo), await workspaceIn(other)];

    // Somebody else's, sent to this person.
    const { api: host } = await signedUpContext('pinnedhost', { verified: true });
    const { session: theirs } = (await (await getSession(host)).json()) as {
      session: { activeOrganizationId: string };
    };
    const sent = await host.post(
      `/api/v1/organizations/${theirs.activeOrganizationId}/invitations`,
      { data: { email: user.email, role: 'member' } },
    );
    expect(sent.status(), await sent.text()).toBe(201);
    const invitation = `/api/v1/invitations/${((await sent.json()) as { id: string }).id}`;

    const minted = await api.post('/api/v1/tokens', {
      data: {
        name: 'pinned',
        scopes: ['workspaces:write', 'invitations:write'],
        organizationIds: [pinnedTo],
      },
    });
    expect(minted.status(), await minted.text()).toBe(201);
    const asToken = await tokenContext(((await minted.json()) as { token: string }).token);
    const failOnStatusCode = false;
    const data = { userId: owner.id };
    for (const [code, refused] of [
      ['ORG_012', await asToken.get(`${outside}/members`, { failOnStatusCode })],
      ['ORG_012', await asToken.post(`${outside}/members`, { data, failOnStatusCode })],
      ['ORG_012', await asToken.delete(`${outside}/members/${owner.id}`, { failOnStatusCode })],
      ['ORG_012', await asToken.patch(outside, { data: { name: 'After' }, failOnStatusCode })],
      ['ORG_012', await asToken.post(`${outside}/set-active`, { failOnStatusCode })],
      ['ORG_012', await asToken.delete(outside, { failOnStatusCode })],
      ['ORG_008', await asToken.get(invitation, { failOnStatusCode })],
      ['ORG_008', await asToken.post(`${invitation}/accept`, { failOnStatusCode })],
      ['ORG_008', await asToken.post(`${invitation}/reject`, { failOnStatusCode })],
      ['ORG_008', await asToken.post(`${invitation}/cancel`, { failOnStatusCode })],
    ] as const) {
      expect(refused.status(), refused.url()).toBe(404);
      expect(((await refused.json()) as { code?: string }).code, refused.url()).toBe(code);
    }
    const kept = (await (
      await api.get('/api/v1/workspaces', { params: { organizationId: other } })
    ).json()) as { name: string }[];
    expect(kept.map(({ name }) => name)).toContain('Before');

    // Its owner has the other organization open, and the token acts in its own all the same.
    const renamed = await asToken.patch(inside, { data: { name: 'After' } });
    expect(renamed.status(), await renamed.text()).toBe(200);

    // What the token did is not what its owner had open.
    const again = await newContext();
    expect((await signIn(again, user.email, user.password)).status()).toBe(200);
    const { session: next } = (await (await getSession(again)).json()) as {
      session: { activeOrganizationId: string };
    };
    expect(next.activeOrganizationId).toBe(other);

    // Its own session lists the invitation (a new one, which knows the address is verified).
    for (const list of ['/api/v1/invitations', '/api/v1/invitations/page']) {
      const read = async (context: APIRequestContext) => {
        const body = (await (await context.get(list)).json()) as unknown[] | { data: unknown[] };
        return Array.isArray(body) ? body : body.data;
      };
      expect(await read(again), list).toHaveLength(1);
      expect(await read(asToken), list).toHaveLength(0);
    }
    await asToken.dispose();
  });
});

test.describe('A credential nobody issued', () => {
  // What breaks this: a made-up value beside a real session is passed over, and
  // the request goes on as the session's under a rate-limit bucket of its own.
  test('is refused, also beside a valid session', async () => {
    const { api } = await signedUpContext('madeupkey', { verified: true });
    const statusWith = async (headers: Record<string, string>) =>
      (await api.get('/api/v1/users/me', { headers, failOnStatusCode: false })).status();

    expect(await statusWith({})).toBe(200);
    expect(await statusWith({ 'x-api-key': 'made-up' })).toBe(401);
    expect(await statusWith({ Authorization: 'Bearer made-up' })).toBe(401);
  });
});

test.describe('Channel owners are named in a browser session only', () => {
  // What breaks this: a leaked token with telegram:write or whatsapp:write
  // makes its holder's phone the owner's line, whose turns get the bot's full
  // tools and memory.
  test('a token with the channel write scopes cannot name a Telegram or WhatsApp owner', async () => {
    const { api } = await signedUpContext('chanowner', { verified: true });
    const minted = await mintToken(api, ['telegram:write', 'whatsapp:write'], 'channel owner');
    expect(minted.status, JSON.stringify(minted.body)).toBe(201);
    const asToken = await tokenContext(minted.secret as string);
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [path, data] of [
      [`/api/v1/telegram/accounts/${id}/owner-link`, {}],
      [`/api/v1/whatsapp/accounts/${id}/owner`, { phone: '+34600999888' }],
      [`/api/v1/whatsapp/accounts/${id}/owner/confirm`, { code: '123456' }],
    ] as const) {
      const response = await asToken.post(path, { data, failOnStatusCode: false });
      expect(response.status(), path).toBe(403);
      expect(((await response.json()) as { code?: string }).code, path).toBe('TOKEN_006');
    }
    await asToken.dispose();
  });
});

test.describe('Where session titles run is chosen only by a token that reads them', () => {
  // What breaks this: a token with only bots:write points the workspace's
  // titles at a provider of its choosing, and with them every session's
  // first prompt.
  test('bots:write alone cannot choose the model; with sessions:read it can', async () => {
    const { api } = await signedUpContext('utilscope', { verified: true });
    // Bound to the workspace, so the token acts inside it as its owner.
    const { session } = (await (await getSession(api)).json()) as {
      session: { activeOrganizationId: string };
    };
    const mint = async (scopes: string[]) => {
      const minted = await api.post('/api/v1/tokens', {
        data: { name: 'utility model', scopes, organizationIds: [session.activeOrganizationId] },
      });
      expect(minted.status(), await minted.text()).toBe(201);
      return tokenContext(((await minted.json()) as { token: string }).token);
    };
    const asNarrow = await mint(['bots:write']);
    const refused = await asNarrow.put('/api/v1/utility-model', {
      data: { provider: 'off', model: null },
      failOnStatusCode: false,
    });
    expect(refused.status()).toBe(403);
    expect(((await refused.json()) as { code?: string }).code).toBe('TOKEN_005');
    await asNarrow.dispose();

    const asWide = await mint(['bots:write', 'sessions:read']);
    const saved = await asWide.put('/api/v1/utility-model', {
      data: { provider: 'off', model: null },
      failOnStatusCode: false,
    });
    expect(saved.status(), await saved.text()).toBe(204);
    await asWide.dispose();
  });
});
