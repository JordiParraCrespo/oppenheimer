import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd';
import type { AutomationId } from '@oppenheimer/shared';
import { AutomationVersionConflictError } from '../../application/automation-errors.factory';
import { AutomationPlanFactory } from '../../application/automation-plan.factory';
import { BotRoutineResolver } from '../../application/routines/bot-routine.resolver';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { AutomationEntity } from '../../domain/automation.entity';
import { SaveBotRoutineCommand } from './save-bot-routine.command';

/**
 * Creates or changes a bot's routine. A change to the prompt is the next
 * revision, the triggers are replaced whole, and `enabled` pauses or resumes
 * it; a routine of another bot, or a session automation, is not found. A
 * change to what it runs or when takes the scopes of the credential that made
 * it, so a routine never runs wider than whoever last edited it; a pause, a
 * resume, or a name and prompt sent unchanged leave them as they were.
 * Triggers saved without a webhook take its URL with them (the repository's
 * save drops it in the same transaction).
 */
@CommandHandler(SaveBotRoutineCommand)
export class SaveBotRoutineCommandHandler
  implements ICommandHandler<SaveBotRoutineCommand, AutomationId>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly plan: AutomationPlanFactory,
    private readonly routines: BotRoutineResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: SaveBotRoutineCommand): Promise<AutomationId> {
    const { scope, changes } = command;
    requireTenant(scope);
    const now = this.clock.now().toDate();
    if (changes.triggers) await this.plan.assertMailAccounts(scope, changes.triggers);
    const slackAccountId = changes.triggers
      ? await this.plan.assertSlackChannels(scope, command.botId, changes.triggers)
      : null;
    const triggers = changes.triggers
      ? this.plan.triggers(changes.triggers, now, slackAccountId)
      : undefined;

    if (command.routineId === null) {
      // The tool's schema asks for all three on a create; this is the invariant behind it.
      if (!changes.name || !changes.prompt || !triggers?.length) {
        throw new ArgumentInvalidException('A new routine needs a name, a prompt and a trigger');
      }
      const routine = AutomationEntity.createRoutine({
        organizationId: scope.organizationId,
        ownerUserId: scope.userId,
        botId: command.botId,
        name: changes.name,
        prompt: changes.prompt,
        triggers,
        active: changes.enabled ?? true,
        credentialScopes: command.credentialScopes,
        now,
      });
      await this.automations.insert(routine);
      return routine.id;
    }

    const routine = await this.routines.require(scope, command.botId, command.routineId);
    const version = routine.version;
    // An edit is a real change, not a field present: a save that sends the
    // name and prompt it already has (the tab's dialog, a retried call) keeps
    // the scopes, as a pause does.
    const edits =
      (changes.name !== undefined && changes.name.trim() !== routine.name) ||
      (changes.prompt !== undefined && changes.prompt !== routine.revision.prompt) ||
      triggers !== undefined;
    routine.change({ name: changes.name, triggers }, now);
    routine.reviseRoutine(
      {
        prompt: changes.prompt,
        credentialScopes: edits ? command.credentialScopes : undefined,
      },
      scope.userId,
      now,
    );
    if (changes.enabled === false) routine.pause('user', now);
    if (changes.enabled === true) {
      // Its Slack app may have been reconnected since the pause: a new app.
      if (routine.isPaused && !triggers) await this.plan.rebindSlackOnResume(scope, routine, now);
      routine.resume(now);
    }
    const outcome = await this.automations.save(routine, version);
    if (outcome === 'conflict') throw new AutomationVersionConflictError();
    return routine.id;
  }
}
