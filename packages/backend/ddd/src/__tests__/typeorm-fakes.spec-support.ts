import { DataSource, EntityManager } from 'typeorm';

/**
 * TypeORM's own classes with no connection behind them. Each is the real class,
 * so it fits where the class is asked for without a cast; a spec answers the
 * members the code under test uses, and a statement it did not plan throws
 * instead of reaching a driver.
 */

const unexpected = (member: string) => (): never => {
  throw new Error(`${member} was called, and this test did not expect it`);
};

export function dataSourceFake<Answers extends object>(answers: Answers) {
  return Object.assign(
    new DataSource({ type: 'postgres' }),
    {
      query: unexpected('DataSource.query'),
      transaction: unexpected('DataSource.transaction'),
    },
    answers,
  );
}

export function entityManagerFake<Answers extends object>(answers: Answers) {
  return Object.assign(
    new EntityManager(new DataSource({ type: 'postgres' })),
    {
      query: unexpected('EntityManager.query'),
      getRepository: unexpected('EntityManager.getRepository'),
      createQueryBuilder: unexpected('EntityManager.createQueryBuilder'),
    },
    answers,
  );
}
