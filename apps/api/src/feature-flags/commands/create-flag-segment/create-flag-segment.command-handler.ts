import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  FeatureFlagInvalidSegmentError,
  FeatureFlagSegmentKeyTakenError,
} from '../../application/feature-flag-errors.factory';
import type { FeatureFlagRepositoryPort } from '../../database/feature-flag.repository.port';
import type { FlagSegmentRepositoryPort } from '../../database/flag-segment.repository.port';
import { segmentProblems } from '../../domain/feature-flag.policy';
import { FlagSegmentEntity } from '../../domain/flag-segment.entity';
import { FEATURE_FLAG_REPOSITORY, FLAG_SEGMENT_REPOSITORY } from '../../feature-flags.di-tokens';
import { CreateFlagSegmentCommand } from './create-flag-segment.command';

/**
 * Creates a segment. The key is checked and the row written under the flag
 * write lock, so the second of two requests for one key is told it is taken.
 */
@CommandHandler(CreateFlagSegmentCommand)
export class CreateFlagSegmentCommandHandler
  implements ICommandHandler<CreateFlagSegmentCommand, AggregateID>
{
  constructor(
    @Inject(FLAG_SEGMENT_REPOSITORY)
    private readonly segments: FlagSegmentRepositoryPort,
    @Inject(FEATURE_FLAG_REPOSITORY)
    private readonly flags: FeatureFlagRepositoryPort,
  ) {}

  async execute(command: CreateFlagSegmentCommand): Promise<AggregateID> {
    const problems = segmentProblems(command.conditions);
    if (problems.length > 0) {
      throw new FeatureFlagInvalidSegmentError({
        detail: problems.join('; '),
        extensions: { segment: command.key, problems },
      });
    }

    return this.flags.serialized(async (manager) => {
      if ((await this.segments.findOneByKey(command.key, manager)).isSome()) {
        throw new FeatureFlagSegmentKeyTakenError({
          detail: `A segment "${command.key}" already exists.`,
          extensions: { segment: command.key },
        });
      }

      const segment = FlagSegmentEntity.createNew(
        {
          key: command.key,
          name: command.name,
          description: command.description,
          conditions: command.conditions,
        },
        { actorId: command.actorId, comment: command.comment },
      );
      await this.segments.save(segment, manager);
      return segment.id;
    });
  }
}
