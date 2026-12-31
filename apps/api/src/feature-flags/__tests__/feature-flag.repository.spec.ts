import type { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../__tests__/store-fakes.spec-support';
import { FeatureFlagMapper } from '../database/feature-flag.mapper';
import { FeatureFlagOrmEntity } from '../database/feature-flag.orm-entity';
import { FeatureFlagRepository } from '../database/feature-flag.repository';
import { FeatureFlagEntity } from '../domain/feature-flag.entity';

/** A repository whose transaction is one fake manager that records what runs on it. */
function repository() {
  const locks: unknown[] = [];
  const saved: unknown[] = [];
  const manager = entityManagerFake({
    query: vi.fn(async (_sql: string, params: unknown[]) => {
      locks.push(params[0]);
    }),
    getRepository: vi.fn(() => ({
      save: vi.fn(async (record: FeatureFlagOrmEntity) => {
        saved.push(record);
        return record;
      }),
    })),
  });
  const outbox = outboxServiceFake({
    transaction: <T>(work: (manager: EntityManager) => Promise<T>) => work(manager),
    stageEvents: async () => {},
  });
  vi.spyOn(outbox, 'transaction');
  const flags = new FeatureFlagRepository(
    ormRepositoryFake(FeatureFlagOrmEntity, {}),
    new FeatureFlagMapper(),
    outbox,
  );
  return { flags, manager, locks, saved, outbox };
}

describe('FeatureFlagRepository.serialized', () => {
  it('hands the work the transaction that holds the flag write lock', async () => {
    const { flags, manager, locks } = repository();

    const received = await flags.serialized(async (m) => m);

    expect(received).toBe(manager);
    expect(locks).toEqual([0x666c6167]);
  });

  it('writes and stages events on the manager it is given, not on a second transaction', async () => {
    const { flags, manager, saved, outbox } = repository();
    const flag = FeatureFlagEntity.createFor('api_token_creation', true);
    flag.setEnabled(false, { actorId: testId('admin-1') }, new Date());

    await flags.serialized((m) => flags.save(flag, m));

    expect(saved).toHaveLength(1);
    expect(outbox.stageEvents).toHaveBeenCalledWith(manager, flag.domainEvents);
    expect(outbox.transaction).toHaveBeenCalledTimes(1);
  });

  it('lets the next write run after one fails', async () => {
    const { flags } = repository();

    await expect(flags.serialized(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await flags.serialized(async () => 'next')).toBe('next');
  });
});
