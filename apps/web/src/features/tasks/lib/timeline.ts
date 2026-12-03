import type { TimelineRow } from '@oppenheimer/design-system-web';
import type { MilestoneEntity, TaskEntity } from '@oppenheimer/frontend-consumer';

/**
 * The Milestones view's timeline: a row per project that has a milestone with
 * an end date, its share of tasks done, and those milestones in date order,
 * each from its start when it has one. A milestone with no end has no place
 * on a line of days; the cards under the timeline still show it.
 */
export function timelineRows(
  projects: readonly { id: string; name: string }[],
  milestones: readonly MilestoneEntity[],
  tasks: readonly TaskEntity[],
  projectIds?: readonly string[],
): TimelineRow[] {
  return projects
    .filter((project) => !projectIds || projectIds.includes(project.id))
    .map((project) => {
      const own = tasks.filter((task) => task.projectId === project.id);
      const done = own.filter((task) => task.isDone).length;
      return {
        id: project.id,
        name: project.name,
        progress: own.length ? Math.round((done / own.length) * 100) : 0,
        milestones: milestones
          .filter((milestone) => milestone.projectId === project.id && milestone.targetDate)
          .sort((a, b) => ((a.targetDate ?? '') < (b.targetDate ?? '') ? -1 : 1))
          .map((milestone) => ({
            id: milestone.id,
            name: milestone.name,
            start: milestone.startDate ?? undefined,
            due: milestone.targetDate as string,
            done: milestone.doneCount,
            total: milestone.totalCount,
          })),
      };
    })
    .filter((row) => row.milestones.length > 0);
}
