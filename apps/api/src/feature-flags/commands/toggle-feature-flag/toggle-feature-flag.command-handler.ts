import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { getFlagDefinition, isFeatureFlagKey } from '@oppenheimer/shared/feature-flags';
import { FeatureFlagUnknownFlagError } from '../../application/feature-flag-errors.factory';
import type { FeatureFlagRepositoryPort } from '../../database/feature-flag.repository.port';
import { FeatureFlagEntity } from '../../domain/feature-flag.entity';
import { FEATURE_FLAG_REPOSITORY } from '../../feature-flags.di-tokens';
import { ToggleFeatureFlagCommand } from './toggle-feature-flag.command';

/**
 * Flips the master switch and nothing else, so pulling a kill switch in an
 * incident cannot also clobber targeting someone else was editing: it reads
 * the targeting it keeps and saves it under the flag write lock, where no edit
 * can land in between. Flipping it to where it already is writes nothing and
 * audits nothing.
 */
@CommandHandler(ToggleFeatureFlagCommand)
export class ToggleFeatureFlagCommandHandler
  implements ICommandHandler<ToggleFeatureFlagCommand, AggregateID>
{
  constructor(
    @Inject(FEATURE_FLAG_REPOSITORY)
    private readonly flags: FeatureFlagRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: ToggleFeatureFlagCommand): Promise<AggregateID> {
    if (!isFeatureFlagKey(command.key)) {
      throw new FeatureFlagUnknownFlagError({
        detail: `No flag "${command.key}" is declared in the catalog.`,
        extensions: { flag: command.key },
      });
    }

    const key = command.key;
    return this.flags.serialized(async (manager) => {
      const found = await this.flags.findOneByKey(key, manager);
      const flag = found.isSome()
        ? found.unwrap()
        : FeatureFlagEntity.createFor(key, getFlagDefinition(key).defaultValue);

      const changed = flag.setEnabled(
        command.enabled,
        {
          actorId: command.actorId,
          comment: command.comment,
        },
        this.clock.now().toDate(),
      );
      if (changed) await this.flags.save(flag, manager);
      return flag.id;
    });
  }
}
