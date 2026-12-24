/**
 * What a quick add says it files under: the milestone the board is narrowed
 * to, else its project; null when the card goes to Unassigned.
 */
export function filedName(
  milestone: { name: string } | undefined,
  project: { name: string; isUnassigned: boolean } | undefined,
): string | null {
  if (milestone) return milestone.name;
  if (!project || project.isUnassigned) return null;
  return project.name;
}
