/** Which module of the API owns a table. */
import { filesOf } from './constants.mjs';

/** `sessions`, of a file under `apps/api/src/sessions/`. */
export const moduleOf = (path) => path.split('/')[3];

/** The module that owns each table, by the table's name and by its entity's. */
export function ownersOf(tree) {
  const owners = new Map();
  for (const { path, text } of filesOf(tree)) {
    if (!path.startsWith('apps/api/src/') || !path.endsWith('.orm-entity.ts')) continue;
    const declared = text.matchAll(/(?:@Entity\('|export class )(\w+)/g);
    for (const [, name] of declared) owners.set(name, moduleOf(path));
  }
  return owners;
}
