import { OppenheimerApp } from '@oppenheimer/frontend-core';

const unplanned = (method: string) => async (): Promise<never> => {
  throw new Error(`The spec did not plan a call to ${method}`);
};

/**
 * The real kernel whose container answers with the given services: the
 * product's `*App.for()` wrapper resolves its services through the container,
 * so a spec binds the fakes under the tokens it exercises. A product service
 * it did not bind fails the read by name, and the platform behind the kernel's
 * own services answers nothing.
 */
export function fakeKernel(services: Record<symbol, unknown>): OppenheimerApp {
  const app = OppenheimerApp.create({
    apiBaseUrl: 'http://api.test',
    storage: {
      get: unplanned('storage.get'),
      set: unplanned('storage.set'),
      remove: unplanned('storage.remove'),
      clear: unplanned('storage.clear'),
    },
    authClient: {
      signIn: unplanned('authClient.signIn'),
      signUp: unplanned('authClient.signUp'),
      signInSocial: unplanned('authClient.signInSocial'),
      signOut: unplanned('authClient.signOut'),
      forgotPassword: unplanned('authClient.forgotPassword'),
      resetPassword: unplanned('authClient.resetPassword'),
      sendVerificationEmail: unplanned('authClient.sendVerificationEmail'),
      getSession: unplanned('authClient.getSession'),
      getAuthHeaders: unplanned('authClient.getAuthHeaders'),
    },
  });
  for (const token of Object.getOwnPropertySymbols(services)) {
    const binding = app.container.isBound(token)
      ? app.container.rebind(token)
      : app.container.bind(token);
    binding.toConstantValue(services[token]);
  }
  return app;
}
