import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { FlagCondition, FlagRule } from '@oppenheimer/shared/feature-flags';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { sessionsWaitingForALock } from '../../__tests__/uncommitted-write.spec-support';
import { CreateFlagSegmentCommand } from '../commands/create-flag-segment/create-flag-segment.command';
import { CreateFlagSegmentCommandHandler } from '../commands/create-flag-segment/create-flag-segment.command-handler';
import { DeleteFlagSegmentCommand } from '../commands/delete-flag-segment/delete-flag-segment.command';
import { DeleteFlagSegmentCommandHandler } from '../commands/delete-flag-segment/delete-flag-segment.command-handler';
import { UpdateFeatureFlagCommand } from '../commands/update-feature-flag/update-feature-flag.command';
import { UpdateFeatureFlagCommandHandler } from '../commands/update-feature-flag/update-feature-flag.command-handler';
import { UpdateFlagSegmentCommand } from '../commands/update-flag-segment/update-flag-segment.command';
import { UpdateFlagSegmentCommandHandler } from '../commands/update-flag-segment/update-flag-segment.command-handler';
import { FeatureFlagMapper } from '../database/feature-flag.mapper';
import { FeatureFlagOrmEntity } from '../database/feature-flag.orm-entity';
import { FeatureFlagRepository } from '../database/feature-flag.repository';
import { FlagSegmentMapper } from '../database/flag-segment.mapper';
import { FlagSegmentOrmEntity } from '../database/flag-segment.orm-entity';
import { FlagSegmentRepository } from '../database/flag-segment.repository';
import { FeatureFlagEntity } from '../domain/feature-flag.entity';

/**
 * The flag and segment repositories on the migrated schema, driven by the commands that
 * write segments. An edit replaces the whole row, so it has to read under the lock it
 * writes under: without it, the slower of two admins puts the other's change back and
 * audits a `before` that was never there, an edit racing a delete brings the segment
 * back, and the second of two creates is a 500 instead of a taken key.
 */
describe('flag segment writes (integration)', () => {
  let dataSource: DataSource;
  let flags: FeatureFlagRepository;
  let segments: FlagSegmentRepository;

  /** What the commits so far owe the audit trail, oldest first. */
  const changes = async (): Promise<Record<string, unknown>[]> =>
    (await dataSource.query(`SELECT "payload" FROM "outbox_message" ORDER BY "createdAt"`)).map(
      (row: { payload: Record<string, unknown> }) => row.payload,
    );

  const mailAt = (domain: string): FlagCondition[] => [
    { attribute: 'email', operator: 'ends_with', values: [domain] },
  ];
  const admin = { actorId: null };
  const create = (key: string) =>
    new CreateFlagSegmentCommandHandler(segments, flags).execute(
      new CreateFlagSegmentCommand({
        key,
        name: 'Beta',
        conditions: mailAt('@acme.test'),
        ...admin,
      }),
    );
  const update = (props: { key: string; name?: string }) =>
    new UpdateFlagSegmentCommandHandler(segments, flags, systemClock).execute(
      new UpdateFlagSegmentCommand({ ...props, ...admin }),
    );
  const remove = (key: string) =>
    new DeleteFlagSegmentCommandHandler(segments, flags).execute(
      new DeleteFlagSegmentCommand({ key, ...admin }),
    );
  const stored = async (key: string) => {
    const found = await segments.findOneByKey(key);
    return found.isSome() ? { name: found.unwrap().name, on: found.unwrap().conditions } : null;
  };

  /** Starts `write` and answers once it has finished or waits on another transaction's lock. */
  async function started(write: () => Promise<unknown>): Promise<{ answer: Promise<unknown> }> {
    let settled = false;
    const answer = write()
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    const deadline = Time.now().add(Duration.seconds(5));
    while (!settled && Time.now().isBefore(deadline)) {
      if ((await sessionsWaitingForALock(dataSource)) > 0) break;
    }
    return { answer };
  }

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [FeatureFlagOrmEntity, FlagSegmentOrmEntity, OutboxMessageSchema],
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    flags = new FeatureFlagRepository(
      dataSource.getRepository(FeatureFlagOrmEntity),
      new FeatureFlagMapper(),
      outbox,
    );
    segments = new FlagSegmentRepository(
      dataSource.getRepository(FlagSegmentOrmEntity),
      new FlagSegmentMapper(),
      outbox,
    );
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM feature_flag');
    await dataSource.query('DELETE FROM feature_flag_segment');
    await dataSource.query('DELETE FROM outbox_message');
  });

  it('keeps both of two edits made at once, and audits the second against the first', async () => {
    await create('beta');
    const second = await flags.serialized(async (manager) => {
      const segment = (await segments.findOneByKey('beta', manager)).unwrap();
      const waiting = await started(() => update({ key: 'beta', name: 'Renamed' }));
      segment.update({ conditions: mailAt('@globex.test') }, admin, new Date());
      await segments.save(segment, manager);
      return waiting;
    });
    await second.answer;

    expect(await stored('beta')).toEqual({ name: 'Renamed', on: mailAt('@globex.test') });
    expect((await changes()).at(-1)).toMatchObject({
      action: 'segment_updated',
      before: { name: 'Beta', conditions: mailAt('@globex.test') },
      after: { name: 'Renamed', conditions: mailAt('@globex.test') },
    });
  });

  // Breaks when the key is not in the query: an edit then lands on whichever row comes first.
  it('finds a segment and a flag by its own key', async () => {
    await create('beta');
    await create('gamma');
    await update({ key: 'gamma', name: 'Second' });
    await flags.serialized(async (manager) => {
      await flags.save(FeatureFlagEntity.createFor('api_token_creation', true), manager);
    });

    expect(await stored('beta')).toMatchObject({ name: 'Beta' });
    expect(await stored('gamma')).toMatchObject({ name: 'Second' });
    expect(await stored('delta')).toBeNull();
    expect((await flags.findOneByKey('api_token_creation')).unwrap().key).toBe(
      'api_token_creation',
    );
    expect((await flags.findOneByKey('another_flag')).isNone()).toBe(true);
  });

  it('does not bring back a segment deleted while an edit was on its way', async () => {
    await create('beta');
    const edit = await flags.serialized(async (manager) => {
      const segment = (await segments.findOneByKey('beta', manager)).unwrap();
      const waiting = await started(() => update({ key: 'beta', name: 'Renamed' }));
      segment.delete(admin);
      expect(await segments.delete(segment, manager)).toBe(true);
      return waiting;
    });

    expect(await edit.answer).toMatchObject({ code: 'FLAG_004' });
    expect(await stored('beta')).toBeNull();
  });

  it('tells the second of two creates that the key is taken', async () => {
    const [first, second] = await Promise.all(
      [create('beta'), create('beta')].map((made) => made.catch((error: unknown) => error)),
    );

    expect([first, second].filter((answer) => typeof answer === 'string')).toHaveLength(1);
    expect([first, second]).toContainEqual(expect.objectContaining({ code: 'FLAG_005' }));
    expect((await changes()).map((change) => change.action)).toEqual(['segment_created']);
  });

  it('keeps a segment a flag targets, and deletes it once none does', async () => {
    await create('beta');
    const target = (rules: FlagRule[]) =>
      new UpdateFeatureFlagCommandHandler(flags, segments, systemClock).execute(
        new UpdateFeatureFlagCommand({
          key: 'api_token_creation',
          enabled: true,
          rules,
          fallthrough: { value: false },
          ...admin,
        }),
      );
    await target([
      {
        id: 'r1',
        conditions: [{ attribute: 'segment', operator: 'in', values: ['beta'] }],
        serve: { value: true },
      },
    ]);
    await expect(remove('beta')).rejects.toMatchObject({ code: 'FLAG_006' });
    expect(await stored('beta')).not.toBeNull();

    await target([]);
    await remove('beta');
    expect(await stored('beta')).toBeNull();
  });

  it('moves the fingerprint replicas poll on any change to a row, and on nothing else', async () => {
    await create('beta');
    const before = await segments.fingerprint();
    expect(await segments.fingerprint()).toBe(before);
    await update({ key: 'beta', name: 'Renamed' });
    expect(await segments.fingerprint()).not.toBe(before);
  });
});
