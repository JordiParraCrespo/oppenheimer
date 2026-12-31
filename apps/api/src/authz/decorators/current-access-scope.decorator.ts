import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';

/** Where `AccessScopeInterceptor` leaves the resolved scope. */
export const ACCESS_SCOPE_KEY = 'accessScope';

/** Only populated on routes whose controller applies `AccessScopeInterceptor`. */
export const CurrentAccessScope = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessScope => {
    const request = context.switchToHttp().getRequest();
    const scope = request[ACCESS_SCOPE_KEY];
    if (!scope) {
      // allow(plain-error): a controller without the interceptor is a wiring fault that fails its every call; no client can act on it
      throw new Error(
        'No AccessScope on the request. Add @UseInterceptors(AccessScopeInterceptor) to the controller.',
      );
    }
    return scope;
  },
);
