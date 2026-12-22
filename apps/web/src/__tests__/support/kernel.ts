import { type IAuthClient, type IStorageService, OppenheimerApp } from '@oppenheimer/frontend-core';
import { vi } from 'vitest';

/** No account behind it: requests carry no headers, and nothing signs in. */
export function signedOutAuthClient(): IAuthClient {
  const refuse = () => Promise.reject(new Error('signed out: this spec signs nobody in'));
  return {
    signIn: refuse,
    signUp: refuse,
    signInSocial: refuse,
    signOut: () => Promise.resolve(),
    forgotPassword: refuse,
    resetPassword: refuse,
    sendVerificationEmail: refuse,
    getSession: () => Promise.resolve(null),
    getAuthHeaders: () => Promise.resolve({}),
  };
}

export function memoryStorage(): IStorageService {
  const items = new Map<string, string>();
  return {
    get: async (key) => items.get(key) ?? null,
    set: async (key, value) => void items.set(key, value),
    remove: async (key) => void items.delete(key),
    clear: async () => items.clear(),
  };
}

/** The real kernel, signed out, whose container answers each token with what `resolve` gives. */
export function kernelResolving(resolve: (token: string) => unknown): OppenheimerApp {
  const app = OppenheimerApp.create({
    apiBaseUrl: 'http://api.test',
    storage: memoryStorage(),
    authClient: signedOutAuthClient(),
  });
  vi.spyOn(app.container, 'get').mockImplementation((token) =>
    resolve(typeof token === 'symbol' ? (token.description ?? '') : String(token)),
  );
  return app;
}
