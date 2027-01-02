import { createHash, randomBytes } from 'node:crypto';
import type { Clock } from '@oppenheimer/backend-core';
import {
  createDesktopCodeSchema,
  desktopChallengeSchema,
  exchangeDesktopCodeSchema,
} from '@oppenheimer/shared';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import {
  answersChallenge,
  DESKTOP_CODE_LIFETIME,
  maySignDesktopIn,
} from '../domain/desktop-sign-in.policy';

/** What a code stands for while it waits: the browser's session, and the app that asked. */
const pendingSchema = z.object({ sessionId: z.string(), challenge: desktopChallengeSchema });

/** One answer for every code that signs nobody in, so a guess learns nothing. */
const invalidCode = () =>
  new APIError('BAD_REQUEST', {
    code: 'DESKTOP_CODE_INVALID',
    message: 'This sign-in code is not valid or has expired',
  });

/** Codes are kept by digest, beside the session's id: the table signs nobody in. */
const identifierOf = (code: string) =>
  `desktop-sign-in:${createHash('sha256').update(code).digest('hex')}`;

/**
 * Signs the desktop app in from the system browser, since Google refuses to
 * sign anyone in inside an app's own window. The browser, signed in, asks for a
 * code bound to the app's challenge; the app exchanges it, with the secret
 * behind the challenge, for a session of its own.
 *
 * A Better Auth plugin rather than a slice because the exchange is a sign-in:
 * `multiSession` and `admin` (a ban) act on it through their hooks, as on any other.
 */
export function desktopSignIn({ clock }: { clock: Clock }) {
  return {
    id: 'desktop-sign-in',
    endpoints: {
      createDesktopCode: createAuthEndpoint(
        '/desktop-sign-in/code',
        { method: 'POST', body: createDesktopCodeSchema, use: [sessionMiddleware] },
        async (ctx) => {
          const { session } = ctx.context.session;
          // `impersonatedBy` is the admin plugin's column, which this one's types do not know.
          if (!maySignDesktopIn(session as { impersonatedBy?: unknown })) {
            throw new APIError('FORBIDDEN', {
              code: 'DESKTOP_SIGN_IN_IMPERSONATING',
              message: 'Stop impersonating this account before signing the desktop app in',
            });
          }
          const code = randomBytes(32).toString('base64url');
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: identifierOf(code),
            value: JSON.stringify({
              sessionId: session.id,
              challenge: ctx.body.challenge,
            } satisfies z.infer<typeof pendingSchema>),
            expiresAt: clock.now().add(DESKTOP_CODE_LIFETIME).toDate(),
          });
          return ctx.json({ code });
        },
      ),
      exchangeDesktopCode: createAuthEndpoint(
        '/desktop-sign-in/exchange',
        { method: 'POST', body: exchangeDesktopCodeSchema },
        async (ctx) => {
          const { internalAdapter } = ctx.context;
          // Deletes the row and answers it to one caller only, and never past
          // its expiry. Spent before it is checked: a wrong secret gets one try.
          const spent = await internalAdapter.consumeVerificationValue(identifierOf(ctx.body.code));
          if (!spent) throw invalidCode();
          const pending = pendingSchema.parse(JSON.parse(spent.value));
          if (!answersChallenge(ctx.body.verifier, pending.challenge)) throw invalidCode();

          // Read again: a sign-out, a ban or a password reset since then ended it.
          const row = await ctx.context.adapter.findOne<{ token: string }>({
            model: 'session',
            where: [{ field: 'id', value: pending.sessionId }],
          });
          const browser = row && (await internalAdapter.findSession(row.token));
          if (!browser || browser.session.expiresAt <= clock.now().toDate()) throw invalidCode();

          const session = await internalAdapter.createSession(browser.user.id);
          await setSessionCookie(ctx, { session, user: browser.user });
          return ctx.json({ success: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
