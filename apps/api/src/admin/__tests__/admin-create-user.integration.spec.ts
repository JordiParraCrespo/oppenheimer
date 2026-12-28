import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';

/** `POST /v1/admin/users` through the whole app, down to the account's row. */
describe('Admin create user (integration)', () => {
  let api: CredentialApi;
  const { call, signUp } = credentialFlows(() => api);

  beforeAll(async () => {
    api = await startCredentialApi();
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  // Regression: the one name was sent alone, the row needs a first and a last
  // name, and every valid request answered 502.
  it.each([
    ['Ada King Lovelace', 'Ada', 'King Lovelace'],
    ['Ada', 'Ada', ''],
  ])('creates an account for the name "%s"', async (name, firstName, lastName) => {
    const suffix = lastName ? 'two' : 'one';
    const admin = await signUp(`creates-${suffix}@example.com`);
    await api.dataSource.query(`UPDATE "user" SET "role" = 'superadmin' WHERE "id" = $1`, [
      admin.id,
    ]);
    await api.app.get<SessionCachePort>(SESSION_CACHE).refreshUser(admin.id);

    const created = await call('/api/v1/admin/users', {
      method: 'POST',
      token: admin.sessionToken,
      body: { email: `created-${suffix}@example.com`, name, role: ['user', 'admin'] },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(
      await api.dataSource.query(
        'SELECT "name", "firstName", "lastName", "role" FROM "user" WHERE "email" = $1',
        [`created-${suffix}@example.com`],
      ),
    ).toEqual([{ name, firstName, lastName, role: 'user,admin' }]);
  });
});
