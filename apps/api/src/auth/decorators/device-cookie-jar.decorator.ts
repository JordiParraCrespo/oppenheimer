import type { IncomingMessage } from 'node:http';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { AccountSelectingRequest } from '../domain/acting-account.types';
import { AuthErrors } from '../domain/auth.errors';
import { presentedCredential } from '../domain/presented-credential.policy';
import type { DeviceCookieJar } from '../infrastructure/device-accounts.port';
import { deviceCookieHeaderOf } from '../infrastructure/device-cookies.util';

/**
 * The request's cookies as the browser sent them, and the session the request
 * acts with: what the device-accounts routes read and rewrite.
 *
 * Those routes act on the browser's cookies, so a request that also presents a
 * credential (a bearer session token, an API token) is refused rather than
 * served: the account it authenticated as need not be the one the cookies name,
 * and a sign-out would revoke the cookies' account instead.
 */
export const DeviceCookies = createParamDecorator(
  (_data: unknown, context: ExecutionContext): DeviceCookieJar => {
    const request = context.switchToHttp().getRequest<IncomingMessage & AccountSelectingRequest>();
    if (presentedCredential(request.headers) !== null) {
      throw new AppError(AuthErrors.ENDPOINT_NOT_TOKEN_ACCESSIBLE, {
        detail: 'The accounts on a device are its session cookies; send them without a credential.',
      });
    }
    return {
      cookieHeader: deviceCookieHeaderOf(request),
      actingToken: request.actingAccount?.sessionToken ?? null,
    };
  },
);
