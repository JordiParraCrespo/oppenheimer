import '@oppenheimer/env/load';
import { DataSource } from 'typeorm';
import { cliDataSourceOptions } from './cli-data-source';

/**
 * Data source used by the TypeORM CLI (`migration:generate` / `migration:run` /
 * `migration:revert`). The runtime app configures TypeORM in `AppModule`.
 *
 * The migrations glob is resolved relative to this file so it works both when
 * run through ts-node (`src/`) and from the compiled output (`dist/`).
 */
export default new DataSource({
  ...cliDataSourceOptions,
  migrations: [`${__dirname}/../migrations/*{.ts,.js}`],
});
