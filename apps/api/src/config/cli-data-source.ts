import { OutboxMessageSchema } from '@oppenheimer/backend-ddd';
import type { DataSourceOptions } from 'typeorm';
import { entityGlobs } from './entity-paths';

/**
 * The connection and entities of the DataSources that run outside Nest: the
 * TypeORM CLI (`data-source.ts`) and the seed (`database/seed.ts`). The app
 * itself loads entities through `autoLoadEntities` in `AppModule`; these find
 * each module's own (`entity-paths.ts`), so a new ORM entity is registered only
 * in its module, with `TypeOrmModule.forFeature`.
 */
export const cliDataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: Number.parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'oppenheimer',
  password: process.env.DB_PASSWORD || 'oppenheimer',
  database: process.env.DB_DATABASE || 'oppenheimer',
  entities: [...entityGlobs(`${__dirname}/..`), OutboxMessageSchema],
} satisfies DataSourceOptions;
