import type { IncomingMessage } from 'node:http';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AccountSelectingRequest } from '../domain/acting-account.types';
import type { DeviceCookieJar } from '../infrastructure/device-accounts.port';
import { deviceCookieHeaderOf } from '../infrastructure/device-cookies.util';

/**
 * The request's cookies as the browser sent them, and the session the request
 * acts with: what the device-accounts routes read and rewrite.
 */
export const DeviceCookies = createParamDecorator(
  (_data: unknown, context: ExecutionContext): DeviceCookieJar => {
    const request = context.switchToHttp().getRequest<IncomingMessage & AccountSelectingRequest>();
    return {
      cookieHeader: deviceCookieHeaderOf(request),
      actingToken: request.actingAccount?.sessionToken ?? null,
    };
  },
);
