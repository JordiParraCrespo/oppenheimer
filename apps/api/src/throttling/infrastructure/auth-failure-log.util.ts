/**
 * The structured record of the auth-failure limiter failing open. It takes
 * the fault alone, so the caller's address and the credential's key cannot
 * ride along into the log.
 */
export type AuthFailureLimiterFault =
  | 'Auth failure not counted'
  | 'Credential voucher not written'
  | 'Auth failure budget unavailable; allowing';

export interface AuthFailureLimiterLog {
  message: AuthFailureLimiterFault;
  error: string;
}

export function authFailureLimiterLog(
  message: AuthFailureLimiterFault,
  error: string,
): AuthFailureLimiterLog {
  return { message, error };
}
