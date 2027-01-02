import type { UserId } from '@oppenheimer/shared';

/**
 * The account a request acts as when it names one of the accounts signed in
 * on the device (`X-Oppenheimer-Account`, or `?account=` on a stream), as the
 * account selection middleware stamps it: once per request, frozen, before
 * Better Auth or any guard runs. `sessionToken` is the session it acts with,
 * read from the signed cookie the browser already held for that account.
 *
 * Absent when the request named no account: the main session cookie acts, as
 * it always has.
 */
export interface ActingAccount {
  readonly userId: UserId;
  readonly sessionToken: string;
}

export interface AccountSelectingRequest {
  actingAccount?: ActingAccount;
  /**
   * The account named on a request that carries a bearer credential. Nothing
   * is selected for it (a token is one account already); the credential's
   * resolution refuses it when the credential belongs to someone else.
   */
  requestedAccount?: string;
}
