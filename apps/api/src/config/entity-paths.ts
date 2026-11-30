/**
 * Where ORM entities live: each module's `database/*.orm-entity.ts`, the one
 * place the structure check admits them. The DataSources that run outside Nest
 * (the TypeORM CLI, the seed) find them here, so a module's new table needs no
 * line in a central list; the app registers the same entities through
 * `TypeOrmModule.forFeature` and `autoLoadEntities`.
 */
export function entityGlobs(root: string): string[] {
  return [`${root}/*/database/*.orm-entity{.ts,.js}`];
}
