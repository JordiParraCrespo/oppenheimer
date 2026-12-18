import {
  adminClient,
  inferAdditionalFields,
  multiSessionClient,
  organizationClient,
} from 'better-auth/client/plugins';
import { organizationSharedOptions } from './organization-options';
import { userAdditionalFields } from './user-fields';

/**
 * The client halves of the server's `admin`, `organization` and
 * `multiSession` plugins in
 * `apps/api/src/auth/infrastructure/better-auth.config.ts`, plus its user
 * fields. `multiSession`'s own routes are closed on the server (they hand
 * session tokens to the page): a client reaches the device's accounts through
 * `GET /v1/auth/device-accounts` in the generated API client, never through
 * `authClient.multiSession`. Platform-specific plugins, if a client needs any,
 * are prepended by the app.
 *
 * A factory rather than a shared array so each client gets fresh plugin
 * instances. The return type is deliberately inferred — and this entry ships
 * as TypeScript source — so Better Auth's type
 * inference flows through to each app's `createAuthClient` call.
 */
export function sharedClientPlugins() {
  return [
    inferAdditionalFields({ user: userAdditionalFields }),
    adminClient(),
    organizationClient(organizationSharedOptions),
    multiSessionClient(),
  ] as const;
}

export { organizationSharedOptions } from './organization-options';
export type {
  AuthSession,
  AuthSessionUser,
} from './session';
export { toAuthSession } from './session';
export { consumeSessionPreload } from './session-preload';
export { type AuthErrorResult, AuthRequestError, unwrap } from './unwrap';
export { userAdditionalFields } from './user-fields';
