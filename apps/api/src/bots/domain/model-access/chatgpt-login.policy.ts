import type { OrganizationId } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';

/**
 * A ChatGPT sign-in in progress: the device code ChatGPT handed out, the
 * workspace it was started for and when it lapses. The API keeps nothing while
 * it waits; the console holds it, sealed, and hands it back on every poll.
 */
export interface ChatgptLoginFlow {
  deviceAuthId: string;
  userCode: string;
  organizationId: OrganizationId;
  expiresAt: Date;
  /** The pace ChatGPT asked polls to keep, in seconds; the API holds every client to it. */
  intervalSeconds: number;
}

/** How long a device code is polled for: the Codex CLI gives up after fifteen minutes. */
export const CHATGPT_LOGIN_TTL_MS = Duration.minutes(15).toMilliseconds();

/** Refreshed this long before ChatGPT's expiry, so a turn never starts on a token about to lapse. */
export const CHATGPT_REFRESH_MARGIN_MS = Duration.minutes(5).toMilliseconds();

export function chatgptLoginExpiry(now: Date): Date {
  return Time.fromDate(now).add(Duration.milliseconds(CHATGPT_LOGIN_TTL_MS)).toDate();
}

/** Whether a poll may go on with `flow`: started for this workspace, and not past its time. */
export function isChatgptLoginOpen(
  flow: ChatgptLoginFlow,
  organizationId: OrganizationId,
  now: Date,
): boolean {
  return flow.organizationId === organizationId && flow.expiresAt.getTime() > now.getTime();
}

/** Whether an access token expiring at `expiresAt` can still start a turn. */
export function isChatgptTokenFresh(expiresAt: Date, now: Date): boolean {
  return (
    Time.fromDate(expiresAt)
      .since(Time.fromDate(now))
      .compareTo(Duration.milliseconds(CHATGPT_REFRESH_MARGIN_MS)) > 0
  );
}
