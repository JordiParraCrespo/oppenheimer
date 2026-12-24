import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../auth/__tests__/credential-flows.spec-support';

/**
 * What a person types reaches storage as typed, through the whole request
 * pipeline. What breaks this: a global pipe that rewrites text, which stored
 * `use Array<string>` as `use Array` and set a password other than the one
 * the person chose; and a character Postgres refuses reaching a query, which
 * answered a 500.
 */
describe('Typed text (integration)', () => {
  let api: CredentialApi;
  const { call, signUp } = credentialFlows(() => api);

  const SIGNED_UP_WITH = 'Integration-test-password-1';
  const TYPED = 'Tr0ub4dor<3&horse>staple-long';
  const STRIPPED = 'Tr0ub4dorstaple-long';

  beforeAll(async () => {
    api = await startCredentialApi();
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  const signIn = async (email: string, password: string) =>
    (await call('/api/auth/sign-in/email', { method: 'POST', body: { email, password } })).status;

  const changePassword = (token: string, currentPassword: string, newPassword: string) =>
    call('/api/v1/profile/password', {
      method: 'POST',
      token,
      body: { currentPassword, newPassword, revokeOtherSessions: false },
    });

  it('signs in with the password that was typed, angle brackets included', async () => {
    const owner = await signUp('typed-password@example.com');

    expect((await changePassword(owner.sessionToken, SIGNED_UP_WITH, TYPED)).status).toBe(204);

    expect(await signIn(owner.email, TYPED)).toBe(200);
    expect(await signIn(owner.email, STRIPPED)).toBe(401);
  });

  it('keeps working for a password the API used to strip, and takes the typed one in its place', async () => {
    const owner = await signUp('stripped-password@example.com');
    await changePassword(owner.sessionToken, SIGNED_UP_WITH, STRIPPED);

    expect(await signIn(owner.email, STRIPPED)).toBe(200);
    expect((await changePassword(owner.sessionToken, STRIPPED, TYPED)).status).toBe(204);
    expect(await signIn(owner.email, TYPED)).toBe(200);
  });

  it('signs in with the password an administrator typed', async () => {
    const admin = await signUp('types-for-others@example.com');
    await api.dataSource.query(`UPDATE "user" SET "role" = 'admin' WHERE "id" = $1`, [admin.id]);
    const { SESSION_CACHE } = await import('../auth/auth.di-tokens');
    await api.app.get(SESSION_CACHE).refreshUser(admin.id);
    const owner = await signUp('typed-by-admin@example.com');

    const set = await call(`/api/v1/admin/users/${owner.id}/set-password`, {
      method: 'POST',
      token: admin.sessionToken,
      body: { newPassword: TYPED },
    });

    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(await signIn(owner.email, TYPED)).toBe(200);
  });

  it('stores a task as typed', async () => {
    const owner = await signUp('typed-task@example.com');
    const typed = {
      title: 'Why does `if (a < b && c > d)` fail in <Button>?',
      notes: 'use Array<string>\n<script>alert(1)</script>',
    };

    const created = await call('/api/v1/tasks', {
      method: 'POST',
      token: owner.sessionToken,
      body: typed,
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject(typed);
  });

  it('drops the characters Postgres refuses instead of answering a 500', async () => {
    const owner = await signUp('nul-task@example.com');

    const created = await call('/api/v1/tasks', {
      method: 'POST',
      token: owner.sessionToken,
      body: { title: 'Fix\u0000 the build', notes: 'from a\u0000 terminal \ud83d end 😀' },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      title: 'Fix the build',
      notes: 'from a terminal \uFFFD end 😀',
    });
  });

  it('refuses a title of nothing but NUL as the empty title it is', async () => {
    const owner = await signUp('only-nul-task@example.com');
    const created = await call('/api/v1/tasks', {
      method: 'POST',
      token: owner.sessionToken,
      body: { title: '\u0000' },
    });
    expect(created.status).toBe(400);
  });
});
