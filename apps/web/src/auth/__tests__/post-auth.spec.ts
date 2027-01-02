import { afterEach, describe, expect, it, vi } from 'vitest';
import { postAuth } from '../lib/post-auth';

/**
 * Where a call to a Better Auth plugin goes. What breaks this: a console whose
 * API is on another origin that posts to itself, and an API that hangs leaving
 * the screen waiting for good.
 */
describe('postAuth', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('asks the API the console is set to, for a limited time', async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
    vi.stubGlobal('fetch', fetched);
    vi.stubEnv('VITE_API_URL', 'https://api.example');
    await postAuth('/some/plugin', {});
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe('https://api.example/api/auth/some/plugin');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
