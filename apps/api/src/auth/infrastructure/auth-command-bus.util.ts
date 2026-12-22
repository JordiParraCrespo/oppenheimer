import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { CommandBase } from '@oppenheimer/backend-ddd';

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
  userId: string;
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
  const account = { userId: context.userId };
  if (!commandBus) {
    logger.debug({
      message: `No command bus registered; the caller must ${context.description} itself`,
      ...account,
    });
    return;
  }

  try {
    await commandBus.execute(command);
  } catch (error) {
    logger.error(
      { message: `Could not ${context.description}`, ...account },
      error instanceof Error ? error.stack : String(error),
    );
  }
}

/**
 * Run a use case from a Better Auth hook that must not be reported as done
 * when the use case is not: the failure is logged like
 * {@link dispatchFromAuthHook}'s, then thrown, so the endpoint that awaited
 * the hook answers an error instead of success.
 *
 * Only for a hook Better Auth awaits inside its endpoint (`onPasswordReset`);
 * a throw from a `databaseHooks.*.after` would go unhandled. Without a command
 * bus it throws as well: a process that cannot run the use case cannot claim
 * it ran.
 */
export async function dispatchFromAuthHookOrFail(
  command: CommandBase,
  context: AuthHookDispatch,
): Promise<void> {
  const account = { userId: context.userId };
  if (!commandBus) {
    logger.error({
      message: `No command bus registered; cannot ${context.description}`,
      ...account,
    });
    throw new Error(`No command bus registered; cannot ${context.description}`);
  }

  try {
    await commandBus.execute(command);
  } catch (error) {
    logger.error(
      { message: `Could not ${context.description}`, ...account },
      error instanceof Error ? error.stack : String(error),
    );
    throw error;
  }
}

/**
 * Hands the running application's `CommandBus` to the hooks, and takes it back
 * when the module goes away — otherwise a test that rebuilds the module leaves
 * the variable above pointing at a `CommandBus` whose injector is gone.
 */
@Injectable()
export class AuthCommandBusBridge implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly bus: CommandBus) {}

  onModuleInit(): void {
    commandBus = this.bus;
  }

  onModuleDestroy(): void {
    if (commandBus === this.bus) commandBus = undefined;
  }
}
