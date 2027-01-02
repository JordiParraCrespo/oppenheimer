import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import { type AutomationId, FIELD_BOUNDS } from '@oppenheimer/shared';
import { AutomationNotFoundError } from '../../application/automation-errors.factory';
import { sessionTargetOf } from '../../application/session-target.policy';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { AutomationEntity } from '../../domain/automation.entity';
import { keptPrefix } from '../../domain/routines/routine-webhook.policy';
import { DuplicateAutomationCommand } from './duplicate-automation.command';

/**
 * Duplicate: "{name} copy", owned by whoever duplicated it, with the same
 * instructions, place and triggers — and a first revision of its own, because
 * the copy's history starts here.
 */
@CommandHandler(DuplicateAutomationCommand)
export class DuplicateAutomationCommandHandler
  implements ICommandHandler<DuplicateAutomationCommand, AutomationId>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: DuplicateAutomationCommand): Promise<AutomationId> {
    const { scope } = command;
    const original = requireFound(
      await this.automations.findOneById(scope, command.automationId),
      AutomationNotFoundError,
    );
    // The editor's routes are a session automation's; a bot routine changes through its bot.
    const target = sessionTargetOf(original);
    const {
      id: _id,
      kind: _kind,
      number: _number,
      createdAt: _createdAt,
      ...revision
    } = target.revision;
    const copy = AutomationEntity.createNew({
      organizationId: original.organizationId,
      projectId: target.projectId,
      ownerUserId: scope.userId,
      name: keptPrefix(`${original.name} copy`, FIELD_BOUNDS.displayName.max),
      revision: { ...revision, createdByUserId: scope.userId },
      triggers: original.triggers.map((trigger) => ({ ...trigger, id: randomUUID() })),
      active: !original.isPaused,
      overlap: original.overlap,
      maxRunsPerHour: original.maxRunsPerHour,
      now: this.clock.now().toDate(),
    });
    await this.automations.insert(copy);
    return copy.id;
  }
}
