import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

/**
 * The prefix is plural because the Go runner owns `HOST_00x` and `PAIR_00x` in
 * the same `apps/docs/docs/errors.md`, and a code may only be claimed once.
 *
 * Two entries are deliberately opaque. A rejected registration token does not
 * say whether it was used, expired, revoked or never real, and a rejected host
 * assertion does not say whether the signature, the audience, the expiry or the
 * replay guard refused it: each of those answers would turn the endpoint into an
 * oracle for guessing the credential.
 */
export const HostErrors = {
  /**
   * Also raised for a host that exists but sits outside the caller's access
   * scope — the scoped read cannot see it, and distinguishing the two would
   * confirm the id.
   */
  NOT_FOUND: {
    code: 'HOSTS_001',
    message: 'Host not found',
    httpStatus: 404,
  },
  PAIRING_TOKEN_NOT_FOUND: {
    code: 'HOSTS_002',
    message: 'Pairing token not found',
    httpStatus: 404,
  },
  PAIRING_TOKEN_REJECTED: {
    code: 'HOSTS_003',
    message: 'The registration token was rejected',
    httpStatus: 401,
  },
  NOT_CONFIGURED: {
    code: 'HOSTS_004',
    message: 'Hosts are not configured on this server',
    httpStatus: 503,
  },
  ASSERTION_REJECTED: {
    code: 'HOSTS_005',
    message: 'The host assertion was rejected',
    httpStatus: 401,
  },
  /**
   * Every unspent token is a live way to add a machine to the account until it
   * expires, so one person may hold only a few at once.
   */
  TOO_MANY_PAIRING_TOKENS: {
    code: 'HOSTS_006',
    message: 'Too many pairing tokens are open',
    httpStatus: 429,
  },
  /**
   * No image is parked for that command for this host: it was already
   * pulled, it expired, or it was parked for another host — the three are one
   * answer, so the route cannot be used to probe which.
   */
  FILE_NOT_PARKED: {
    code: 'HOSTS_007',
    message: 'No file is waiting for that command',
    httpStatus: 404,
  },
  /** Something only a connected runner can do was asked of a host with no live link. */
  OFFLINE: {
    code: 'HOSTS_008',
    message: 'The host is not connected',
    httpStatus: 409,
  },
  /**
   * Someone else wrote the host while this change was being made, again on
   * the retry from a fresh read. Nothing was changed; read it and decide again.
   */
  CHANGED_CONCURRENTLY: {
    code: 'HOSTS_009',
    message: 'The host changed while this was being saved',
    httpStatus: 409,
  },
  /** The ticket store would not take a desktop ticket; asking again mints another. */
  DESKTOP_TICKET_UNAVAILABLE: {
    code: 'HOSTS_010',
    message: 'A desktop ticket could not be issued',
    httpStatus: 503,
  },
  /** The runner on the host is from before `host.diagnose`. */
  DIAGNOSIS_UNSUPPORTED: {
    code: 'HOSTS_011',
    message: 'The runner on the host is too old to check it',
    httpStatus: 409,
  },
  /** The runner took the question and gave no diagnosis: none in time, or a failure. */
  DIAGNOSIS_UNANSWERED: {
    code: 'HOSTS_012',
    message: 'The host did not answer the check',
    httpStatus: 504,
  },
} as const satisfies Record<string, ErrorDefinition>;
