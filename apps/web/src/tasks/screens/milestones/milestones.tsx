import type { MilestoneTimelineControls } from '@oppenheimer/design-system-web';
import { soleProjectOf } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MilestoneDialog } from '../../dialogs/milestone/milestone';
import { useScopeProject } from '../../hooks/use-scope-project';
import { PlanFilters } from '../../plan-filters/plan-filters';
import { MilestonesHeader } from './milestones-header';
import { MilestonesTimeline } from './milestones-timeline/milestones-timeline';
import { MilestonesTimelineSkeleton } from './milestones-timeline/milestones-timeline-skeleton';

/**
 * Plan's Milestones (the 2026-10-13 `Tasks` frame): the header, the Project
 * filter and the timeline. The header's buttons move the timeline and open New
 * milestone; a milestone on it opens its edit dialog. The screen holds what the
 * two share: the timeline's handle and which milestone the dialog is for.
 */
export function MilestonesScreen() {
  const { t } = useTranslation();
  const { projectIds } = useScopeProject();
  const timeline = useRef<MilestoneTimelineControls>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);

  return (
    <div className="flex flex-col gap-7">
      <MilestonesHeader
        onToday={() => timeline.current?.today()}
        onEarlier={() => timeline.current?.earlier()}
        onLater={() => timeline.current?.later()}
        onNew={() => setEditing('new')}
      />
      <PlanFilters view="milestones" />
      <QueryState>
        <QueryState.Pending>
          <MilestonesTimelineSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('tasks.milestones.loadFailed')} />
        <QueryState.Data>
          <MilestonesTimeline controls={timeline} onEdit={(id) => setEditing(id)} />
        </QueryState.Data>
      </QueryState>
      {editing ? (
        <MilestoneDialog
          milestoneId={editing === 'new' ? undefined : editing}
          projectId={soleProjectOf({ projectIds }) || undefined}
          onClose={() => setEditing(null)}
          onDeleted={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
