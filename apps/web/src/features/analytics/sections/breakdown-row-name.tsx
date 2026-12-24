import type { AnalyticsBreakdownGroup } from '@oppenheimer/frontend-consumer';
import { Link } from '@tanstack/react-router';

/**
 * What a breakdown's row is: a session, a link to it; a task, by its name; or
 * a project, blank until the names answer and `unnamedProject` when they
 * never name it.
 */
export function BreakdownRowName({
  group,
  row,
  projectNames,
  unnamedSession,
  unnamedProject,
}: {
  group: AnalyticsBreakdownGroup;
  row: { id: string; name: string | null };
  projectNames: ReadonlyMap<string, string> | undefined;
  unnamedSession: string;
  unnamedProject: string;
}) {
  if (group === 'sessions') {
    return (
      <Link to="/sessions/$sessionId" params={{ sessionId: row.id }} className="hover:underline">
        {row.name || unnamedSession}
      </Link>
    );
  }
  if (group === 'tasks') return row.name;
  return projectNames && (projectNames.get(row.id) ?? unnamedProject);
}
