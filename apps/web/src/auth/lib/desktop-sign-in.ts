import { AppError, type SocialAuthIntent, unwrapBody } from '@oppenheimer/frontend-core';
import type {
  CreateDesktopCodeDto,
  ExchangeDesktopCodeDto,
} from '@oppenheimer/shared/schemas/desktop-sign-in';
import { z } from 'zod';
import { accountHeaders, forgetDesktopReturn, isDesktopReturn } from '@/lib/auth-client';
import { postAuth } from './post-auth';
import { type desktopSignInSearchSchema, socialIntentSchema } from './search';

type DesktopSignInSearch = z.infer<typeof desktopSignInSearchSchema>;

/** What the app is waiting with: the digest of its secret, and where it listens on this computer. */
export interface DesktopRequest {
  challenge: string;
  state: string;
  port: number;
}

/** The app's request in the address, or null for a page opened any other way. */
export function desktopRequestOf({
  challenge,
  state,
  port,
}: DesktopSignInSearch): DesktopRequest | null {
  return challenge && state && port ? { challenge, state, port } : null;
}

/**
 * What the provider buttons ask for: what the app's own screen did (its sign-in
 * form or Create account). An identity with no account here is refused from a
 * sign-in, and this page is where the person then makes the account.
 */
export function desktopIntentOf({ error, intent }: DesktopSignInSearch): SocialAuthIntent {
  return error === 'signup_disabled' ? 'sign-up' : (intent ?? 'sign-in');
}

/** `NOT_STARTED_HERE` has its own `errors.byCode` entry; `FAILED` reads as the screen's own fallback. */
const DesktopSignInErrors = {
  FAILED: { code: 'DESKTOP_CLIENT_001', message: 'The desktop sign-in could not be finished' },
  NOT_STARTED_HERE: {
    code: 'DESKTOP_CLIENT_002',
    message: 'This window did not start the sign-in its address names',
  },
} as const;

/**
 * Whether the address names a sign-in that was handed over before, or that this
 * tab never made. The app no longer listens for it, so nothing here can finish it.
 */
export const isStaleReturn = (failure: unknown) =>
  failure instanceof AppError && failure.code === DesktopSignInErrors.NOT_STARTED_HERE.code;

const codeAnswerSchema = z.object({ code: z.string() });

/**
 * The address that hands the sign-in this tab has just made to the app: a code
 * only that app can exchange, at the port it listens on, on this computer and
 * nowhere else. The tab's mark is spent once there is a code, so a request that
 * failed can be made again by a reload.
 */
export async function desktopHandover(
  { challenge, state, port }: DesktopRequest,
  { returned, intent }: { returned: string; intent: SocialAuthIntent },
): Promise<string> {
  if (!isDesktopReturn(returned)) throw new AppError(DesktopSignInErrors.NOT_STARTED_HERE);
  const dto: CreateDesktopCodeDto = { challenge };
  const answer = await unwrapBody(
    // The tab's account: another tab may have signed one in since.
    postAuth('/desktop-sign-in/code', dto, accountHeaders()),
    DesktopSignInErrors.FAILED,
  );
  const { code } = codeAnswerSchema.parse(answer);
  forgetDesktopReturn();
  return `http://127.0.0.1:${port}/?${new URLSearchParams({ code, state, intent })}`;
}

/** What the app opens its window with, in the fragment, which no server is sent. */
export function desktopCodeOf(hash: string): { code: string; intent: SocialAuthIntent } {
  const params = new URLSearchParams(hash);
  return {
    code: params.get('code') ?? '',
    intent: socialIntentSchema.catch('sign-in').parse(params.get('intent')),
  };
}

/** The cookie's name, as the app writes it. `__Host-` keeps a page on a sibling domain from setting it. */
export const verifierCookieName = (protocol: string) =>
  `${protocol === 'https:' ? '__Host-' : ''}oppenheimer-desktop-sign-in`;

/**
 * The secret behind the code, which the app leaves in a cookie of its own window
 * (`apps/desktop/src/sign-in.cjs`), read once. A link cannot set it, so nobody
 * can sign another person's browser in to an account of theirs by sending them
 * here.
 */
function takeDesktopVerifier(): string | undefined {
  const { protocol } = window.location;
  const name = verifierCookieName(protocol);
  const pair = document.cookie.split('; ').find((cookie) => cookie.startsWith(`${name}=`));
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every browser.
  document.cookie = `${name}=; path=/; max-age=0${protocol === 'https:' ? '; secure' : ''}`;
  return pair?.slice(name.length + 1);
}

/** Signs this window in with the code its app was handed. */
export async function exchangeDesktopCode(code: string): Promise<void> {
  const verifier = takeDesktopVerifier();
  if (!verifier) throw new AppError(DesktopSignInErrors.NOT_STARTED_HERE);
  const dto: ExchangeDesktopCodeDto = { code, verifier };
  await unwrapBody(postAuth('/desktop-sign-in/exchange', dto), DesktopSignInErrors.FAILED);
}
