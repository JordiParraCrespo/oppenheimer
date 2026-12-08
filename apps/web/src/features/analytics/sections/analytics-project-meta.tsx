import { PageHeaderSep } from '@oppenheimer/design-system-web';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsProjectLabel } from '../hooks/use-analytics-project-label';

/**
 * "In <project>" and its separator, at the head of a tab's meta line while
 * Analytics is narrowed to a project; nothing otherwise. For a tab another
 * feature draws, which the route hands it to.
 */
export function AnalyticsProjectMeta() {
  const { projectId } = useAnalyticsProject();
  const label = useAnalyticsProjectLabel(projectId);
  if (!label) return null;
  return (
    <>
      <span className="text-fg">{label}</span>
      <PageHeaderSep />
    </>
  );
}
