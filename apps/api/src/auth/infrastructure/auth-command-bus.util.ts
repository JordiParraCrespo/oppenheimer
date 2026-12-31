import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { loggedStack } from '@oppenheimer/backend-core';
import type { CommandBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

const logger = new Logger('AuthHooks');

/**
 * The running application's command bus, or `undefined` outside it.
 *
 * Written by {@link AuthCommandBusBridge} and by nothing else — there is no
 * exported setter, because a public one is an invitation for a second writer
 * and this has exactly one legitimate owner. A short-lived script that imports
 * `auth` (the seed) leaves it unset and does sign-up's side effects itself.
 */
let commandBus: CommandBus | undefined;

/** What a failed dispatch is logged with: the account by its id, never its address. */
interface AuthHookDispatch {
  description: string;
  userId: UserId;
}

/**
 * Run one of the app's use cases from a Better Auth hook.
 *
 * Better Auth is configured at module scope because its HTTP handler is
 * mounted before Nest builds its injector, so its hooks cannot inject
 * anything; this is the one hole through that wall, and what crosses it is a
 * command, exactly what a controller would send.
 *
 * Best-effort: Better Auth does not await `databaseHooks.*.after`, so a
 * rejection would be unhandled, and failing the sign-up is wrong anyway. An
 * account whose workspace did not land can still sign in and create one on
 * `/onboarding`. It must not fail quietly: every failure is logged with the
 * account it was owed to.
 */
export async function dispatchFromAuthHook(
  command: CommandBase,
  context: AuthHookDispatch,
): Promise<void> {
  const owed = { task: context.description, userId: context.userId };
  if (!commandBus) {
    logger.debug({
      message: 'No command bus registered; the caller must do this itself',
      ...owed,
    });
    return;
  }

  try {
    await commandBus.execute(command);
  } catch (error) {
    logger.error({ message: 'A use case an auth hook owed failed', ...owed }, loggedStack(error));
  }
}

/**
 * Run a use case from a Better Auth hook that must not be reported as done
 * when the use case is not: the failure is logged like
 * {@link dispatchFromAuthHook}'s, then thrown, so the endpoint that awaited
 * the hook answers an error instead of success. Answers what the use case does.
 *
 * Only for a hook Better Auth awaits inside its endpoint (`onPasswordReset`,
 * `beforeDeleteOrganization`); a throw from a `databaseHooks.*.after` would go unhandled. Without a command
 * bus it throws as well: a process that cannot run the use case cannot claim
 * it ran.
 */
export async function dispatchFromAuthHookOrFail<Answer = void>(
  command: CommandBase,
  context: AuthHookDispatch,
): Promise<Answer> {
  const owed = { task: context.description, userId: context.userId };
  if (!commandBus) {
    logger.error({
      message: 'No command bus registered; an auth hook cannot do this',
      ...owed,
    });
    // allow(plain-error): in the API `AuthModule` sets the bus before the server listens; only a script gets here
    throw new Error(`No command bus registered; cannot ${context.description}`);
  }

  try {
    return await commandBus.execute<CommandBase, Answer>(command);
  } catch (error) {
    logger.error({ message: 'A use case an auth hook owed failed', ...owed }, loggedStack(error));
    throw error;
  }
}

/**
 * Hands the running application's `CommandBus` to the hooks, and takes it back
 * when the module goes away — otherwise a test that rebuilds the module leaves
 * the variable above pointing at a `CommandBus` whose injector is gone. After
 * the HTTP server closed, so a sign-up still being answered has its hooks run.
 */
@Injectable()
export class AuthCommandBusBridge implements OnModuleInit, OnApplicationShutdown {
  constructor(private readonly bus: CommandBus) {}

  onModuleInit(): void {
    commandBus = this.bus;
  }

  onApplicationShutdown(): void {
    if (commandBus === this.bus) commandBus = undefined;
  }
}
