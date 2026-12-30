/**
 * The fields of `next` that differ from `opened`, what the form held before
 * the person's edits. An edit form saves these alone, so a field left alone never
 * puts back what someone else saved while the form was open. Values compare by
 * what they say: a list or an object is one field, sent whole when any of it
 * changed.
 */
export function changedFields<T extends object>(opened: T, next: T): Partial<T> {
  const changes: Partial<T> = {};
  for (const field of Object.keys(next) as (keyof T)[]) {
    if (JSON.stringify(next[field]) !== JSON.stringify(opened[field])) {
      changes[field] = next[field];
    }
  }
  return changes;
}
