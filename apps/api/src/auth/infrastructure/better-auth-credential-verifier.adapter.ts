import type { IncomingHttpHeaders } from 'node:http';
import { Injectable, Logger } from '@nestjs/common';
import { loggedError } from '@oppenheimer/backend-core';
import { recordOf } from '@oppenheimer/shared/json';
import { APIError } from 'better-auth/api';
import { authFaultLog } from './auth-log.util';
import { auth } from './better-auth.config';
import { betterAuthHeaders, isoTimeOf, userIdOf } from './better-auth.util';
import type {
  CredentialVerifierPort,
  VerifiedOAuthGrant,
  VerifiedSession,
} from './credential-verifier.port';
import { signedDeviceCookies } from './device-cookies.util';

/**
 * {@link CredentialVerifierPort} against Better Auth.
 *
 * The only place that names `auth.api.getMcpSession` / `getSession`. "Not this
 * kind of credential" arrives as a `null` or a rejected `APIError`, and is
 * folded into the `null` the caller branches on; a failure of Better Auth
 * itself (a 5xx, an unreachable store) is not a verdict about the credential
 * and propagates.
 */
@Injectable()
export class BetterAuthCredentialVerifierAdapter implements CredentialVerifierPort {
  private readonly logger = new Logger(BetterAuthCredentialVerifierAdapter.name);

  async verifyOAuthGrant(headers: IncomingHttpHeaders): Promise<VerifiedOAuthGrant | null> {
    const session = await auth.api
      .getMcpSession({ headers: betterAuthHeaders(headers) })
      .catch((error: unknown) => {
        this.logger.debug(authFaultLog('OAuth token verification failed', loggedError(error)));
        return null;
      });

    if (!session?.userId) return null;

    return {
      userId: userIdOf(session.userId),
      accessToken: session.accessToken,
      scopes: session.scopes,
      accessTokenExpiresAt: session.accessTokenExpiresAt,
      // The plugin answers the whole `oauthAccessToken` row, though its type
      // leaves `createdAt` out. Missing, it reads as an unknown issue time,
      // which a password reset refuses.
      issuedAt: isoTimeOf(recordOf(session).createdAt),
    };
  }

  async verifySession(headers: IncomingHttpHeaders): Promise<VerifiedSession | null> {
    try {
      const found = await auth.api.getSession({ headers: betterAuthHeaders(headers) });
      if (!found) return null;
      return {
        session: { ...found.session, userId: userIdOf(found.session.userId) },
        user: { ...found.user, id: userIdOf(found.user.id) },
      };
    } catch (error) {
      if (error instanceof APIError && Number(recordOf(error).statusCode) < 500) return null;
      throw error;
    }
  }

  async signedSessionCookie(headers: IncomingHttpHeaders): Promise<string | null> {
    const context = await auth.$context;
    const cookie = { name: context.authCookies.sessionToken.name, secret: context.secret };
    return signedDeviceCookies(headers.cookie, cookie).main?.token ?? null;
  }
}
