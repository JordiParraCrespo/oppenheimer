import { systemClock } from '@oppenheimer/backend-core';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { mcp } from 'better-auth/plugins';
import { authRateLimit, authRateLimitEnabled } from '../infrastructure/auth-rate-limit.util';
import { desktopSignIn } from '../infrastructure/desktop-sign-in.util';

/**
 * When Better Auth's limiter runs, how often it takes each path, and that the
 * MCP rules name paths the plugin serves. Better Auth matches a custom rule by
 * exact path, so a rule for a path the plugin renamed would match nothing and
 * leave its endpoint on the general hundred a minute without a word.
 */

describe('authRateLimitEnabled', () => {
  it.each([
    [{}, true],
    [{ NODE_ENV: 'development' }, true],
    [{ NODE_ENV: 'production' }, true],
    [{ NODE_ENV: 'test' }, false],
    [{ NODE_ENV: 'development', AUTH_RATE_LIMIT_ENABLED: 'false' }, false],
    [{ NODE_ENV: 'production', AUTH_RATE_LIMIT_ENABLED: 'FALSE' }, false],
    [{ NODE_ENV: 'test', AUTH_RATE_LIMIT_ENABLED: 'true' }, true],
    [{ NODE_ENV: 'development', AUTH_RATE_LIMIT_ENABLED: '' }, true],
    [{ NODE_ENV: 'development', AUTH_RATE_LIMIT_ENABLED: '0' }, true],
  ])('with %o answers %s', (env, enabled) => {
    expect(authRateLimitEnabled(env)).toBe(enabled);
  });
});

describe('authRateLimit', () => {
  const ORIGIN = 'http://localhost:3001';

  afterEach(() => {
    vi.useRealTimers();
  });

  // What breaks this: a rule taken out or loosened, or left on a path that Better Auth has renamed,
  // which then answers 404. One address could guess a password a hundred times a minute.
  it.each([
    ['/sign-up/email', 5],
    ['/sign-in/email', 10],
    ['/request-password-reset', 3],
    ['/reset-password', 5],
    ['/send-verification-email', 3],
    ['/mcp/register', 5],
    ['/mcp/token', 20],
    ['/desktop-sign-in/exchange', 10],
  ])('takes %s %i times a minute from one address', async (path, limit) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { handler } = betterAuth({
      baseURL: ORIGIN,
      secret: 'unit-test-secret-value-of-32-chars',
      database: memoryAdapter({ rateLimit: [] }),
      emailAndPassword: { enabled: true },
      plugins: [mcp({ loginPage: '/login' }), desktopSignIn({ clock: systemClock })],
      rateLimit: authRateLimit({ AUTH_RATE_LIMIT_ENABLED: 'true' }),
    });
    /** Counted before its body is read, so one that is refused for its body is enough. */
    const send = async () => {
      const headers = { 'content-type': 'application/json' };
      const request = { method: 'POST', headers, body: '{}' };
      const { status } = await handler(new Request(`${ORIGIN}/api/auth${path}`, request));
      return status;
    };

    const answers: number[] = [];
    for (let sent = 0; sent <= limit; sent += 1) answers.push(await send());
    expect(answers).toEqual([...Array<number>(limit).fill(400), 429]);
    vi.advanceTimersByTime(59_000);
    expect(await send()).toBe(429);
    vi.advanceTimersByTime(2_000);
    expect(await send()).toBe(400);
  });

  it('limits only MCP paths the plugin serves', () => {
    const served = new Set<string>(
      Object.values(mcp({ loginPage: '/login' }).endpoints).map((endpoint) => endpoint.path),
    );
    const mcpRules = Object.keys(authRateLimit({}).customRules ?? {}).filter((path) =>
      path.startsWith('/mcp/'),
    );

    expect(mcpRules.length).toBeGreaterThan(0);
    expect(mcpRules.filter((path) => !served.has(path))).toEqual([]);
  });
});
