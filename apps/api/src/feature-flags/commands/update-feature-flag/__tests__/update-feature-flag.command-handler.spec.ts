import { FakeClock, Time } from '@oppenheimer/backend-core';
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
import { UpdateFeatureFlagCommand } from '../update-feature-flag.command';
import { UpdateFeatureFlagCommandHandler } from '../update-feature-flag.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const manager = entityManagerFake({});

describe('UpdateFeatureFlagCommandHandler', () => {
  let flags: FeatureFlagRepositoryFake;
  let segments: FlagSegmentRepositoryFake;
  let handler: UpdateFeatureFlagCommandHandler;

  beforeEach(() => {
    flags = featureFlagRepositoryFake({
      findOneByKey: async () => None,
      save: async (flag) => flag,
      serialized: (work) => work(manager),
    });
    segments = flagSegmentRepositoryFake({
      findAll: async () => [
        FlagSegmentEntity.createNew(
          {
            key: 'staff',
            name: 'Staff',
            conditions: [{ attribute: 'email', operator: 'ends_with', values: ['@acme.com'] }],
          },
          { actorId: null },
        ),
      ],
    });
    handler = new UpdateFeatureFlagCommandHandler(
      flags,
      segments,
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const command = (overrides: Partial<UpdateFeatureFlagCommand> = {}) =>
    new UpdateFeatureFlagCommand({
      key: 'api_token_creation',
      enabled: true,
      rules: [
        {
          id: 'staff-only',
          conditions: [{ attribute: 'segment', operator: 'in', values: ['staff'] }],
          serve: { value: true },
        },
      ],
      fallthrough: { value: false },
      comment: 'staff first',
      actorId: testId('admin-1'),
      ...overrides,
    });

  it('checks the segments and saves under the flag write lock', async () => {
    vi.spyOn(flags, 'serialized').mockImplementation(async () => 'held');

    expect(await handler.execute(command())).toBe('held');
    expect(segments.findAll).not.toHaveBeenCalled();
    expect(flags.save).not.toHaveBeenCalled();
  });

  it('creates the row on first save and audits the change', async () => {
    await handler.execute(command());

    const saved = flags.save.mock.calls[0]?.[0];
    expect(saved.key).toBe('api_token_creation');
    expect(saved.rules).toHaveLength(1);
    expect(saved.updatedAt).toEqual(NOW);
    expect(saved.updatedBy).toBe('admin-1');
    expect(saved.domainEvents[0]).toMatchObject({ comment: 'staff first' });
    expect(saved.domainEvents).toHaveLength(1);
    // Read and written on the transaction that holds the lock.
    expect(segments.findAll).toHaveBeenCalledWith(manager);
    expect(flags.save).toHaveBeenCalledWith(saved, manager);
  });

  it('updates the existing row, keeping its salt', async () => {
    const existing = FeatureFlagEntity.createFor('api_token_creation', true);
    flags.findOneByKey.mockResolvedValue(Some(existing));

    await handler.execute(command());

    const saved = flags.save.mock.calls[0]?.[0];
    expect(saved.id).toBe(existing.id);
    expect(saved.salt).toBe(existing.salt);
  });

  it('refuses a key the catalog does not declare', async () => {
    await expect(handler.execute(command({ key: 'made_up' }))).rejects.toMatchObject({
      code: FeatureFlagErrors.UNKNOWN_FLAG.code,
    });
    expect(flags.save).not.toHaveBeenCalled();
  });

  it('refuses targeting that makes no sense for the flag, listing why', async () => {
    await expect(
      handler.execute(
        command({
          rules: [
            {
              id: 'ghost',
              conditions: [{ attribute: 'segment', operator: 'in', values: ['ghost'] }],
              serve: { value: 'yes' },
            },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      code: FeatureFlagErrors.INVALID_TARGETING.code,
      extensions: { problems: expect.arrayContaining([expect.stringMatching(/ghost/)]) },
    });
    expect(flags.save).not.toHaveBeenCalled();
  });
});
