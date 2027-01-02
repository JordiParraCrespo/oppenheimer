import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { entityManagerFake } from '../../../../__tests__/store-fakes.spec-support';
import {
  type FeatureFlagRepositoryFake,
  type FlagSegmentRepositoryFake,
  featureFlagRepositoryFake,
  flagSegmentRepositoryFake,
} from '../../../__tests__/feature-flags-ports.spec-support';
import { FeatureFlagEntity } from '../../../domain/feature-flag.entity';
import { FeatureFlagErrors } from '../../../domain/feature-flags.errors';
import { FlagSegmentEntity } from '../../../domain/flag-segment.entity';
import { DeleteFlagSegmentCommand } from '../delete-flag-segment.command';
import { DeleteFlagSegmentCommandHandler } from '../delete-flag-segment.command-handler';

function staff(): FlagSegmentEntity {
  return FlagSegmentEntity.createNew(
    {
      key: 'staff',
      name: 'Staff',
      conditions: [{ attribute: 'email', operator: 'ends_with', values: ['@acme.com'] }],
    },
    { actorId: null },
  );
}

const manager = entityManagerFake({});

describe('DeleteFlagSegmentCommandHandler', () => {
  let segments: FlagSegmentRepositoryFake;
  let flags: FeatureFlagRepositoryFake;
  let handler: DeleteFlagSegmentCommandHandler;

  beforeEach(() => {
    segments = flagSegmentRepositoryFake({
      findOneByKey: async () => Some(staff()),
      delete: async () => true,
    });
    flags = featureFlagRepositoryFake({
      findAll: async () => [],
      serialized: (work) => work(manager),
    });
    handler = new DeleteFlagSegmentCommandHandler(segments, flags);
  });

  it('deletes an unused segment and audits it', async () => {
    await handler.execute(
      new DeleteFlagSegmentCommand({ key: 'staff', actorId: testId('admin-1') }),
    );

    const deleted = segments.delete.mock.calls[0]?.[0];
    expect(segments.delete).toHaveBeenCalledWith(deleted, manager);
    expect(flags.findAll).toHaveBeenCalledWith(manager);
    expect(deleted.domainEvents.at(-1)).toMatchObject({ action: 'segment_deleted' });
  });

  it('checks the flags and deletes under the flag write lock', async () => {
    vi.spyOn(flags, 'serialized').mockImplementation(async () => 'held');

    expect(
      await handler.execute(
        new DeleteFlagSegmentCommand({ key: 'staff', actorId: testId('admin-1') }),
      ),
    ).toBe('held');
    expect(flags.findAll).not.toHaveBeenCalled();
    expect(segments.delete).not.toHaveBeenCalled();
  });

  it('refuses while a flag still targets it, naming the flag', async () => {
    const flag = FeatureFlagEntity.createFor('api_token_creation', true);
    flag.replaceTargeting(
      {
        enabled: true,
        rules: [
          {
            id: 'staff',
            conditions: [{ attribute: 'segment', operator: 'in', values: ['staff'] }],
            serve: { value: false },
          },
        ],
        fallthrough: { value: true },
      },
      { actorId: null },
      new Date(),
    );
    flags.findAll.mockResolvedValue([flag]);

    await expect(
      handler.execute(new DeleteFlagSegmentCommand({ key: 'staff', actorId: testId('admin-1') })),
    ).rejects.toMatchObject({
      code: FeatureFlagErrors.SEGMENT_IN_USE.code,
      extensions: { usedBy: ['api_token_creation'] },
    });
    expect(segments.delete).not.toHaveBeenCalled();
  });

  it('reports a missing segment as not found', async () => {
    segments.findOneByKey.mockResolvedValue(None);
    await expect(
      handler.execute(new DeleteFlagSegmentCommand({ key: 'ghost', actorId: null })),
    ).rejects.toMatchObject({ code: FeatureFlagErrors.SEGMENT_NOT_FOUND.code });
  });
});
