/**
 * The workspace's projects as far as they are read: the walk of every
 * project, with the ones read by id that lie past it, so a pick past the walk
 * still fills. Undefined until the walk answers.
 */
export function knownProjects<T extends { id: string }>(
  walk: readonly T[] | undefined,
  readById: readonly (T | undefined)[],
): T[] | undefined {
  if (!walk) return undefined;
  const past = readById.flatMap((project) =>
    project && !walk.some((row) => row.id === project.id) ? [project] : [],
  );
  return [...past, ...walk];
}

/** The chip's rows: the pick, then Unassigned while nothing is typed, then the answer, each once. */
export function offeredProjects<T extends { id: string }>(
  picked: T | undefined,
  unassigned: T | undefined,
  answer: { query: string; items: readonly T[] },
): T[] {
  return [
    ...(picked ? [picked] : []),
    ...(unassigned && !answer.query ? [unassigned] : []),
    ...answer.items,
  ].filter((project, index, all) => all.findIndex((row) => row.id === project.id) === index);
}
