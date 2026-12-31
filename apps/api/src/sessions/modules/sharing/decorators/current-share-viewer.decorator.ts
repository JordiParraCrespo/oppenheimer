import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { UserId } from '@oppenheimer/shared';
import type { SessionShareViewer } from '../domain/session-share.entity';

/** The guard put the account there, so its id is a string of ours when it has one. */
function isUserId(value: unknown): value is UserId {
  return typeof value === 'string';
}

/**
 * Who is opening a shared session: the signed-in account
 * `OptionalApiAuthGuard` put on the request, as a share judges it, or `null`
 * for nobody signed in. Read once here, so the two guest routes never parse
 * `request.user`.
 */
export const CurrentShareViewer = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionShareViewer | null => {
    const user = ctx.switchToHttp().getRequest<{ user?: unknown }>().user;
    if (!user || typeof user !== 'object') return null;
    const { id, email, emailVerified } = user as Record<string, unknown>;
    if (!isUserId(id) || typeof email !== 'string') return null;
    return { userId: id, email, emailVerified: emailVerified === true };
  },
);
