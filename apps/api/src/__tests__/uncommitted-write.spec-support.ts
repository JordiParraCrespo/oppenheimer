import type { DataSource, EntityManager } from 'typeorm';

/** How many sessions of this database wait for a lock that another one holds. */
export async function sessionsWaitingForALock(dataSource: DataSource): Promise<number> {
  const [{ waiting }] = await dataSource.query(
    `SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`,
  );
  return waiting;
}

/**
 * Runs `write` while `first` is written and not committed, commits `first` once
 * `write` waits for it, and answers with what `write` then says. So `write` has
 * already read that nothing was there, which two writes started together only
 * sometimes do. Fails when `write` never waits: the race was not exercised.
 */
export async function answerAfterUncommitted<T>(
  dataSource: DataSource,
  first: (manager: EntityManager) => Promise<unknown>,
  write: () => Promise<T>,
): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await first(runner.manager);
    let settled = false;
    const answer = write().finally(() => {
      settled = true;
    });
    // The caller awaits it below; this keeps a failure from being unhandled until then.
    answer.catch(() => undefined);
    let waits = false;
    while (!settled && !waits) {
      waits = (await sessionsWaitingForALock(dataSource)) > 0;
    }
    await runner.commitTransaction();
    const said = await answer;
    if (!waits) throw new Error('The write never waited for the uncommitted one');
    return said;
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
  }
}
