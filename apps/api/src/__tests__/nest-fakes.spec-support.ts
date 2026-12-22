import { ModuleRef, NestContainer } from '@nestjs/core';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';
import { type Mock, vi } from 'vitest';
import { fakeOf } from './port-fake.spec-support';

/**
 * Nest's and TypeORM's own classes as test doubles. Each is the real class,
 * so it fits where the class is asked for without a cast, with its reach
 * replaced: a bus dispatches to the spec's answer, a data source holds no
 * connection.
 */

/** What answers a bus: called with the command or query the code dispatched. */
type Dispatch = Parameters<Mock['mockImplementation']>[0];

/** Resolves nothing: a bus whose `execute` is replaced never looks a handler up. */
class NoModules extends ModuleRef {
  constructor() {
    super(new NestContainer());
  }
  private readonly refuse = (): never => {
    throw new Error('A bus fake looked a handler up, and it has none');
  };
  override get = this.refuse;
  override resolve = this.refuse;
  override create = this.refuse;
}

/** A `CommandBus` whose `execute` is the spec's; without one, dispatching throws. */
export function commandBusFake(execute?: Dispatch) {
  const bus = fakeOf<CommandBus>('CommandBus');
  return bus.track(
    Object.assign(new CommandBus(new NoModules()), {
      execute: vi.fn(execute ?? bus.unexpected('execute')),
    }),
  );
}

/** A `QueryBus` whose `execute` is the spec's; without one, asking throws. */
export function queryBusFake(execute?: Dispatch) {
  const bus = fakeOf<QueryBus>('QueryBus');
  return bus.track(
    Object.assign(new QueryBus(new NoModules()), {
      execute: vi.fn(execute ?? bus.unexpected('execute')),
    }),
  );
}

/**
 * A `DataSource` that never connects. The statement runners a spec answers are
 * its own; the rest throw, so a query no test planned does not reach a driver.
 */
export function dataSourceFake(
  answers: Partial<
    Pick<DataSource, 'initialize' | 'destroy' | 'runMigrations'> & {
      query: Dispatch;
      transaction: Dispatch;
      getRepository: Dispatch;
    }
  > = {},
) {
  const source = fakeOf<DataSource>('DataSource');
  return source.track(
    Object.assign(new DataSource({ type: 'postgres' }), {
      initialize: vi.fn(answers.initialize ?? source.unexpected('initialize')),
      destroy: vi.fn(answers.destroy ?? source.unexpected('destroy')),
      runMigrations: vi.fn(answers.runMigrations ?? source.unexpected('runMigrations')),
      query: vi.fn(answers.query ?? source.unexpected('query')),
      transaction: vi.fn(answers.transaction ?? source.unexpected('transaction')),
      getRepository: vi.fn(answers.getRepository ?? source.unexpected('getRepository')),
    }),
  );
}
