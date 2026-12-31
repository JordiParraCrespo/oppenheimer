import { randomUUID } from 'node:crypto';

/**
 * A new random id of the kind the caller needs, inferred from where it goes:
 * `new BotEntity({ id: newId(), … })` makes a `BotId`.
 */
export function newId<Id extends string = string>(): Id {
  return randomUUID() as Id;
}
