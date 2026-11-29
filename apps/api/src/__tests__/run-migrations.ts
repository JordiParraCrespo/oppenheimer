import { resolve } from 'node:path';
import type { MigrationInterface } from 'typeorm';
import { DataSource } from 'typeorm';
import { migrationFiles } from '../config/migration-paths';

const SOURCE_ROOT = resolve(__dirname, '..');

/**
 * Integration suites build their schema here rather than with `synchronize`, so
 * a mistake in a migration fails a suite rather than production.
 *
 * Discovered from the directory, not listed by hand: a forgotten entry would run
 * the suites against a schema missing columns the entities declare, failing as
 * opaque 500s rather than pointing at the omission.
 */
export async function runAllMigrations(): Promise<void> {
  const migrations = await loadMigrations();

  const runner = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    username: process.env.DB_USERNAME ?? 'test',
    password: process.env.DB_PASSWORD ?? 'test',
    database: process.env.DB_DATABASE ?? 'test',
    migrations,
  });

  await runner.initialize();
  await runner.runMigrations();
  await runner.destroy();
}

/**
 * Every migration class, ordered by the timestamp in its filename — the same
 * order TypeORM applies them in production.
 */
export async function loadMigrations(): Promise<(new () => MigrationInterface)[]> {
  const files = migrationFiles(SOURCE_ROOT);

  if (files.length === 0) {
    throw new Error(`No migrations found under ${SOURCE_ROOT}`);
  }

  const loaded = await Promise.all(files.map((file) => import(file)));

  return loaded.flatMap((module) =>
    Object.values(module).filter(
      (exported): exported is new () => MigrationInterface => typeof exported === 'function',
    ),
  );
}
