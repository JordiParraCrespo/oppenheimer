import { RequestContextService } from '@oppenheimer/backend-ddd/domain';
import type { DataSource } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';

/** One statement as the driver sent it, its whitespace folded, with what it bound. */
export interface SentStatement {
  sql: string;
  parameters: unknown[];
}

/** Every statement `run` sends to Postgres, in order, on any connection of the process. */
export async function sentStatements(run: () => Promise<unknown>): Promise<SentStatement[]> {
  const spy = vi.spyOn(PostgresQueryRunner.prototype, 'query');
  try {
    await run();
    return spy.mock.calls.map(([sql, parameters]) => ({
      sql: String(sql).replace(/\s+/g, ' ').trim(),
      parameters: (parameters as unknown[] | undefined) ?? [],
    }));
  } finally {
    spy.mockRestore();
  }
}

/**
 * How many statements the request that carries `correlationId` sent while `run`
 * ran. The app's own background work sends some beside it, in no request's context.
 */
export async function statementsOfRequest(
  correlationId: string,
  run: () => Promise<unknown>,
): Promise<number> {
  const send = PostgresQueryRunner.prototype.query;
  let sent = 0;
  const spy = vi.spyOn(PostgresQueryRunner.prototype, 'query').mockImplementation(function (
    this: PostgresQueryRunner,
    ...statement
  ) {
    if (RequestContextService.getCorrelationId() === correlationId) sent += 1;
    return send.apply(this, statement);
  });
  try {
    await run();
    return sent;
  } finally {
    spy.mockRestore();
  }
}

/**
 * The plan of a statement the code sent. Sequential scans are off: on tables
 * this small the planner prefers them whatever index could serve, and which
 * index can serve is what a test asks.
 */
export async function planOf(dataSource: DataSource, statement: SentStatement): Promise<string> {
  const plan: { 'QUERY PLAN': string }[] = await dataSource.transaction(async (manager) => {
    await manager.query('SET LOCAL enable_seqscan = off');
    return manager.query(`EXPLAIN ${statement.sql}`, statement.parameters);
  });
  return plan.map((row) => row['QUERY PLAN']).join('\n');
}
