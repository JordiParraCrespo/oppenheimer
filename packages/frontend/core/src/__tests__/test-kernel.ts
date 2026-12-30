import { OppenheimerApp, type OppenheimerAppConfig } from '../di/oppenheimer-app';

const unplanned = (method: string) => async (): Promise<never> => {
  throw new Error(`The spec did not plan a call to ${method}`);
};

/**
 * The real kernel over a platform that answers nothing. A spec spies on the
 * services the hooks under test reach; a read it did not plan fails by name
 * instead of going out to the network.
 */
export function testKernel(
  config: Pick<OppenheimerAppConfig, 'deviceAccounts'> = {},
): OppenheimerApp {
  return OppenheimerApp.create({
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
    ...config,
  });
}
