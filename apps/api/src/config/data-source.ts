import '@oppenheimer/env/load';
import { DataSource } from 'typeorm';
import { cliDataSourceOptions } from './cli-data-source';
import { migrationGlobs } from './migration-paths';

/**
 * Data source used by the TypeORM CLI (`migration:generate` / `migration:run` /
 * `migration:revert`). The runtime app configures TypeORM in `AppModule`.
 *
 * The migration globs are resolved relative to this file so they work both when
 * run through ts-node (`src/`) and from the compiled output (`dist/`).
 */
export default new DataSource({
  ...cliDataSourceOptions,
  migrations: migrationGlobs(`${__dirname}/..`),
});
