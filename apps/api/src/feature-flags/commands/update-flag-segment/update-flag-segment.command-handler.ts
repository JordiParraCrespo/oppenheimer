import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  FeatureFlagInvalidSegmentError,
  FeatureFlagSegmentNotFoundError,
} from '../../application/feature-flag-errors.factory';
import type { FeatureFlagRepositoryPort } from '../../database/feature-flag.repository.port';
import type { FlagSegmentRepositoryPort } from '../../database/flag-segment.repository.port';
import { segmentProblems } from '../../domain/feature-flag.policy';
import { FEATURE_FLAG_REPOSITORY, FLAG_SEGMENT_REPOSITORY } from '../../feature-flags.di-tokens';
import { UpdateFlagSegmentCommand } from './update-flag-segment.command';

/**
 * Edits a segment in place. Every flag targeting it follows the change on its
 * next evaluation — which is the point of a segment, and why the change is
 * audited like a flag change. The read and the save run under the flag write
 * lock: an edit replaces the whole row, so one made on an older read would put
 * another admin's change back, or bring back a segment deleted meanwhile.
 */
@CommandHandler(UpdateFlagSegmentCommand)
export class UpdateFlagSegmentCommandHandler
  implements ICommandHandler<UpdateFlagSegmentCommand, AggregateID>
{
  constructor(
    @Inject(FLAG_SEGMENT_REPOSITORY)
    private readonly segments: FlagSegmentRepositoryPort,
    @Inject(FEATURE_FLAG_REPOSITORY)
    private readonly flags: FeatureFlagRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateFlagSegmentCommand): Promise<AggregateID> {
    if (command.conditions) {
      const problems = segmentProblems(command.conditions);
      if (problems.length > 0) {
        throw new FeatureFlagInvalidSegmentError({
          detail: problems.join('; '),
          extensions: { segment: command.key, problems },
        });
      }
    }

    return this.flags.serialized(async (manager) => {
      const found = await this.segments.findOneByKey(command.key, manager);
      const segment = requireFound(found, FeatureFlagSegmentNotFoundError, {
        detail: `No segment "${command.key}".`,
        extensions: { segment: command.key },
      });
      segment.update(
        { name: command.name, description: command.description, conditions: command.conditions },
        { actorId: command.actorId, comment: command.comment },
        this.clock.now().toDate(),
      );
      await this.segments.save(segment, manager);
      return segment.id;
    });
  }
}
