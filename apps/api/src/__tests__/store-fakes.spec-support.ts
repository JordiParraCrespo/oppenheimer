import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import {
  DataSource,
  EntityManager,
  type EntityTarget,
  type ObjectLiteral,
  Repository,
} from 'typeorm';
import { fakeOf } from './port-fake.spec-support';

/**
 * The stores' own client classes as test doubles. Each is the real class,
 * so it fits where the class is asked for without a cast, holding no connection:
 * a spec replaces the methods the code under test calls, and any other fails
 * the call instead of reaching a server.
 *
 * What a spec passes in is assigned onto the client as it is, so its `vi.fn`s
 * stay its own.
 */

/** A Redis client that never connects: a command no answer replaces throws, naming itself. */
export function redisFake<Answers extends object>(answers: Answers): Redis & Answers;
export function redisFake(): Redis;
export function redisFake(answers: object = {}) {
  const redis = new Redis({ lazyConnect: true });
  // `ready` is what BullMQ waits for before it uses a client it is handed.
  return Object.assign(redis, {
    status: 'ready' as const,
    sendCommand: (command: { name: string }): never => {
      throw new Error(`Redis.${command.name} was called, and this test did not expect it`);
    },
    ...answers,
  });
}

/** A BullMQ queue over `redisFake()`: adding a job no answer takes throws. */
export function queueFake<Answers extends object>(answers: Answers): Queue & Answers {
  const queue = fakeOf<Queue>('Queue');
  return Object.assign(
    new Queue('test-queue', { connection: redisFake(), skipVersionCheck: true }),
    {
      add: queue.unexpected('add'),
      addBulk: queue.unexpected('addBulk'),
      getJob: queue.unexpected('getJob'),
      getJobCounts: queue.unexpected('getJobCounts'),
      upsertJobScheduler: queue.unexpected('upsertJobScheduler'),
    },
    answers,
  );
}

/** An entity manager with no connection: a statement no answer replaces throws. */
export function entityManagerFake<Answers extends object>(answers: Answers) {
  const manager = fakeOf<EntityManager>('EntityManager');
  return Object.assign(
    new EntityManager(new DataSource({ type: 'postgres' })),
    { query: manager.unexpected('query') },
    answers,
  );
}

/** The repository of `target` with no connection: a query no answer replaces throws. */
export function ormRepositoryFake<Row extends ObjectLiteral, Answers extends object>(
  target: EntityTarget<Row>,
  answers: Answers,
): Repository<Row> & Answers {
  const rows = fakeOf<Repository<Row>>('Repository');
  return Object.assign(
    new Repository(target, new EntityManager(new DataSource({ type: 'postgres' }))),
    {
      createQueryBuilder: rows.unexpected('createQueryBuilder'),
      find: rows.unexpected('find'),
      findBy: rows.unexpected('findBy'),
      findOne: rows.unexpected('findOne'),
      findOneBy: rows.unexpected('findOneBy'),
      findAndCount: rows.unexpected('findAndCount'),
      count: rows.unexpected('count'),
      insert: rows.unexpected('insert'),
      save: rows.unexpected('save'),
      update: rows.unexpected('update'),
      delete: rows.unexpected('delete'),
    },
    answers,
  );
}
