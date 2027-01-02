import { FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { entityManagerFake } from '../../../../__tests__/store-fakes.spec-support';
import {
  type FeatureFlagRepositoryFake,
  featureFlagRepositoryFake,
} from '../../../__tests__/feature-flags-ports.spec-support';
import { FeatureFlagEntity } from '../../../domain/feature-flag.entity';
import { ToggleFeatureFlagCommand } from '../toggle-feature-flag.command';
import { ToggleFeatureFlagCommandHandler } from '../toggle-feature-flag.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const manager = entityManagerFake({});

describe('ToggleFeatureFlagCommandHandler', () => {
  let flags: FeatureFlagRepositoryFake;
  let handler: ToggleFeatureFlagCommandHandler;

  beforeEach(() => {
    flags = featureFlagRepositoryFake({
      findOneByKey: async () => None,
      save: async (flag) => flag,
      serialized: (work) => work(manager),
    });
    handler = new ToggleFeatureFlagCommandHandler(flags, new FakeClock(Time.fromDate(NOW)));
  });

  it('pulls a kill switch nobody has configured yet', async () => {
    await handler.execute(
      new ToggleFeatureFlagCommand({
        key: 'api_token_creation',
        enabled: false,
        actorId: testId('admin-1'),
      }),
    );

    const saved = flags.save.mock.calls[0]?.[0];
    expect(saved.enabled).toBe(false);
    expect(saved.updatedAt).toEqual(NOW);
    expect(saved.domainEvents).toHaveLength(1);
    // Read and written on the transaction that holds the lock.
    expect(flags.findOneByKey).toHaveBeenCalledWith('api_token_creation', manager);
    expect(flags.save).toHaveBeenCalledWith(saved, manager);
  });

  it('reads and saves under the flag write lock, so no edit lands in between', async () => {
    vi.spyOn(flags, 'serialized').mockImplementation(async () => 'held');

    const result = await handler.execute(
      new ToggleFeatureFlagCommand({
        key: 'api_token_creation',
        enabled: false,
        actorId: testId('admin-1'),
      }),
    );

    expect(result).toBe('held');
    expect(flags.findOneByKey).not.toHaveBeenCalled();
    expect(flags.save).not.toHaveBeenCalled();
  });

  it('writes nothing when the switch is already where it was asked to go', async () => {
    const flag = FeatureFlagEntity.createFor('api_token_creation', true);
    flag.setEnabled(false, { actorId: null }, NOW);
    flag.clearEvents();
    flags.findOneByKey.mockResolvedValue(Some(flag));

    await handler.execute(
      new ToggleFeatureFlagCommand({
        key: 'api_token_creation',
        enabled: false,
        actorId: testId('admin-1'),
      }),
    );

    expect(flags.save).not.toHaveBeenCalled();
  });
});
