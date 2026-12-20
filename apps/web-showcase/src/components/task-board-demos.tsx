'use client';

import { Button } from '@oppenheimer/design-system-web/button';
import { DragProvider, type SortableGroups, SortableItem, useSortableGroups } from '@oppenheimer/design-system-web/drag';
import { MilestoneCard, MilestoneGrid } from '@oppenheimer/design-system-web/milestone-card';
import { IconButton } from '@oppenheimer/design-system-web/icon-button';
import { EllipsisIcon, PlusIcon, Trash2Icon, XIcon } from '@oppenheimer/design-system-web/icons';
import {
  PageHeader,
  PageHeaderMeta,
  PageHeaderRow,
  PageHeaderSep,
  PageHeaderStat,
} from '@oppenheimer/design-system-web/page-header';
import { StatusDot } from '@oppenheimer/design-system-web/status-dot';
import {
  TASK_STATUS_STATE,
  TaskBoard,
  TaskCard,
  TaskColumn,
  TaskColumnAdd,
  TaskColumnDivider,
  TaskColumnLoadMore,
  TaskComposer,
  TaskPriorityIcon,
  type TaskPriority,
  TaskSelectionBar,
  TaskSessionChip,
  type TaskStatus,
} from '@oppenheimer/design-system-web/task-board';
import * as React from 'react';

import { COLUMNS } from './plan-fixtures';

interface Task {
  id: string;
  title: string;
  notes?: string;
  project?: string;
  milestone?: string;
  due?: string;
  dueTone?: 'soon' | 'overdue';
  priority?: TaskPriority;
  session?: { state: 'running' | 'needs-input' | 'completed'; word: string; name: string; more?: number };
}

const TASKS: Record<string, Task> = {
  t1: { id: 't1', title: 'Write a migration guide for legacy wallet users', priority: 'low', project: 'XRP Mobile', milestone: 'Ship XRP Mobile 2.0 to TestFlight' },
  t2: { id: 't2', title: 'Evaluate Codex for nightly refactors', notes: 'Compare against Claude Code on the atlas test suite before switching anything over.' },
  t3: { id: 't3', title: 'Address review comments on PR #121', project: 'XRP Mobile', milestone: 'Ship XRP Mobile 2.0 to TestFlight', due: 'Oct 7', session: { state: 'running', word: 'Running', name: 'PR #121 porting to peersyst' } },
  t4: { id: 't4', title: 'Draft the beta waitlist email', priority: 'medium', project: 'Atlas', milestone: 'Atlas public beta', due: 'Oct 10' },
  t5: { id: 't5', title: 'Rotate flama-ai API keys', priority: 'urgent', project: 'Client sites', due: 'Yesterday', dueTone: 'overdue' },
  t6: { id: 't6', title: 'Biometric unlock on Android', priority: 'high', notes: 'Blocked on a keystore edge case on Pixel 6.', project: 'XRP Mobile', milestone: 'Ship XRP Mobile 2.0 to TestFlight', due: 'Tomorrow', dueTone: 'soon', session: { state: 'needs-input', word: 'Needs input', name: 'biometric-unlock', more: 1 } },
  t7: { id: 't7', title: 'Atlas onboarding flow', project: 'Atlas', milestone: 'Atlas public beta', due: 'Oct 11', session: { state: 'running', word: 'Running', name: 'atlas-onboarding-flow' } },
  t8: { id: 't8', title: 'Upgrade React Native to 0.76', project: 'XRP Mobile', milestone: 'Ship XRP Mobile 2.0 to TestFlight' },
  t9: { id: 't9', title: 'flama-ai landing copy', project: 'Client sites', session: { state: 'completed', word: 'Completed', name: 'First version of the landing' } },
};


const MILESTONES = [
  { id: 'Ship XRP Mobile 2.0 to TestFlight', meta: ['XRP Mobile', 'Nov 1'] },
  { id: 'Atlas public beta', meta: ['Atlas', 'Nov 16'] },
];

/**
 * Plan's Tasks page as the design system draws it: the display header, the
 * milestones (picking one narrows the board), and the board itself — drag a card
 * within or across columns, check one off, add one at a column's foot.
 */
export function TaskBoardDemo() {
  const [tasks, setTasks] = React.useState(TASKS);
  const [groups, setGroups] = React.useState<SortableGroups>({
    todo: ['t1', 't2', 't3'],
    doing: ['t4', 't5', 't6'],
    review: ['t7'],
    done: ['t8', 't9'],
  });
  const [milestone, setMilestone] = React.useState<string | null>(null);
  const [composing, setComposing] = React.useState<TaskStatus | null>(null);
  const [draft, setDraft] = React.useState('');
  // Done holds more than its first page: Load more stands for the read of the next one.
  const [loadingMore, setLoadingMore] = React.useState(false);

  const visible = (ids: readonly string[]) => (milestone ? ids.filter((id) => tasks[id]?.milestone === milestone) : ids);
  const shown: SortableGroups = Object.fromEntries(Object.entries(groups).map(([k, ids]) => [k, visible(ids)]));
  // A narrowed board moves the cards it shows; the hidden ones keep their place at the end.
  const sortable = useSortableGroups(shown, (next) =>
    setGroups((current) =>
      Object.fromEntries(
        Object.entries(current).map(([k, ids]) => {
          const moved = next[k] ?? [];
          const hidden = ids.filter((id) => !Object.values(next).some((list) => list.includes(id)));
          return [k, [...moved, ...hidden]];
        }),
      ),
    ),
    undefined,
    { live: true },
  );

  const doneIds = groups.done ?? [];
  const open = Object.values(groups).flat().length - doneIds.length;
  const toggle = (id: string) =>
    setGroups((current) => {
      const from = Object.keys(current).find((k) => current[k]?.includes(id)) ?? 'todo';
      const to = from === 'done' ? 'todo' : 'done';
      return {
        ...current,
        [from]: (current[from] ?? []).filter((x) => x !== id),
        [to]: [id, ...(current[to] ?? [])],
      };
    });

  return (
    <div className="flex w-full flex-col gap-9 rounded-xl bg-canvas px-8 pt-10 pb-12">
      <PageHeader>
        <PageHeaderRow
          size="display"
          title="Tasks"
          actions={
            <Button>
              <PlusIcon />
              New task
            </Button>
          }
        />
        <PageHeaderMeta indent={false}>
          <PageHeaderStat value={open}>open</PageHeaderStat>
          <PageHeaderSep />
          <PageHeaderStat value={(groups.doing ?? []).length}>in progress</PageHeaderStat>
          <PageHeaderSep />
          <PageHeaderStat value={doneIds.length}>done</PageHeaderStat>
          <PageHeaderSep />
          <PageHeaderStat value={1} tone="danger">
            overdue
          </PageHeaderStat>
        </PageHeaderMeta>
      </PageHeader>
      <section className="flex flex-col gap-3">
        <div className="flex items-center px-1">
          <span className="eyebrow flex-1">Milestones</span>
          <Button variant="ghost" size="sm">
            <PlusIcon />
            New milestone
          </Button>
        </div>
        <MilestoneGrid>
          {MILESTONES.map((g) => {
            const linked = Object.values(tasks).filter((t) => t.milestone === g.id);
            const done = linked.filter((t) => doneIds.includes(t.id)).length;
            return (
              <MilestoneCard
                key={g.id}
                name={g.id}
                meta={
                  <>
                    {g.meta[0]} <span className="text-fg-subtle">·</span> <span className="figures">{g.meta[1]}</span>
                  </>
                }
                done={done}
                total={linked.length}
                countLabel={`${done} / ${linked.length} tasks`}
                selected={milestone === g.id}
                onSelect={() => setMilestone((current) => (current === g.id ? null : g.id))}
                action={
                  <IconButton size="sm" aria-label="Edit milestone">
                    <EllipsisIcon />
                  </IconButton>
                }
              />
            );
          })}
        </MilestoneGrid>
      </section>
      <DragProvider
        live
        {...sortable}
        overlay={(active) => {
          const task = tasks[active.id];
          return task ? <Card task={task} done={doneIds.includes(task.id)} lifted /> : null;
        }}
      >
        <TaskBoard>
          {COLUMNS.map((column) => (
            <TaskColumn
              key={column.id}
              id={column.id}
              status={column.id}
              label={column.label}
              count={(shown[column.id] ?? []).length}
              items={shown[column.id] ?? []}
              onAdd={() => setComposing(column.id)}
              addLabel={`Add task to ${column.label}`}
              foot={
                <>
                  {column.id === 'done' ? (
                    <>
                      <TaskColumnLoadMore
                        pending={loadingMore}
                        pendingLabel="Loading…"
                        onClick={() => {
                          setLoadingMore(true);
                          window.setTimeout(() => setLoadingMore(false), 1200);
                        }}
                      >
                        Load more
                      </TaskColumnLoadMore>
                      <TaskColumnDivider />
                    </>
                  ) : null}
                  {composing === column.id ? (
                    <TaskComposer
                      value={draft}
                      onValueChange={setDraft}
                      label="Task title"
                      placeholder="What needs doing?"
                      hint={milestone ? `In ${milestone}` : 'In all projects'}
                      onCancel={() => {
                        setComposing(null);
                        setDraft('');
                      }}
                      onSubmit={(title) => {
                        const id = `n${Date.now()}`;
                        setTasks((current) => ({ ...current, [id]: { id, title, milestone: milestone ?? undefined } }));
                        setGroups((current) => ({ ...current, [column.id]: [...(current[column.id] ?? []), id] }));
                        setDraft('');
                      }}
                    />
                  ) : (
                    <TaskColumnAdd onClick={() => setComposing(column.id)}>Add task</TaskColumnAdd>
                  )}
                </>
              }
            >
              {(shown[column.id] ?? []).map((id) => {
                const task = tasks[id];
                if (!task) return null;
                return (
                  <SortableItem key={id} id={id} data={{ type: 'task', label: task.title }}>
                    <Card task={task} done={column.id === 'done'} onToggle={() => toggle(id)} hideMilestone={milestone !== null} />
                  </SortableItem>
                );
              })}
            </TaskColumn>
          ))}
        </TaskBoard>
      </DragProvider>
    </div>
  );
}

function Card({
  task,
  done,
  onToggle,
  hideMilestone,
  lifted,
}: { task: Task; done: boolean; onToggle?: () => void; hideMilestone?: boolean; lifted?: boolean }) {
  return (
    <TaskCard
      title={task.title}
      notes={task.notes}
      done={done}
      onToggleDone={onToggle}
      checkLabel={done ? 'Mark as not done' : 'Mark as done'}
      project={task.project}
      milestone={hideMilestone ? undefined : task.milestone}
      due={task.due}
      dueTone={task.dueTone}
      priority={task.priority ?? null}
      priorityLabel={task.priority ? `${PRIORITY_WORDS[task.priority]} priority` : undefined}
      onStart={lifted ? undefined : () => {}}
      session={
        task.session ? (
          <TaskSessionChip
            state={task.session.state}
            word={task.session.word}
            name={task.session.name}
            more={task.session.more}
            title="Open in console"
          />
        ) : undefined
      }
    />
  );
}

/** The four statuses on the run-state dots, as the column heads and the task dialog draw them. */
const PRIORITY_WORDS: Record<TaskPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

/** The priorities, most first, and none: what the task dialog's Priority row offers. */
export function TaskPriorityIcons() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm text-fg-muted">
      {([null, 'urgent', 'high', 'medium', 'low'] as const).map((priority) => (
        <span key={priority ?? 'none'} className="inline-flex items-center gap-1.5">
          <TaskPriorityIcon priority={priority} />
          {priority ? PRIORITY_WORDS[priority] : 'No priority'}
        </span>
      ))}
    </div>
  );
}

export function TaskStatusDots() {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {COLUMNS.map((c) => (
        <StatusDot key={c.id} state={TASK_STATUS_STATE[c.id]} density="compact">
          {c.label}
        </StatusDot>
      ))}
    </div>
  );
}

/**
 * Cards picked to act on together: ⌘/Ctrl-click or Shift-click a card, and
 * TaskSelectionBar floats at the foot of the viewport with what they can do.
 * Here the bar sits in the flow, under the cards, so the gallery shows it.
 */
export function TaskSelectionDemo() {
  const [picked, setPicked] = React.useState<string[]>(['a', 'c']);
  const cards = [
    { id: 'a', title: 'Draft the beta waitlist email', project: 'Atlas' },
    { id: 'b', title: 'Review the pricing page copy', project: 'Atlas' },
    { id: 'c', title: 'Move Julia website to Hetzner', project: 'Julia' },
  ];
  const toggle = (id: string) =>
    setPicked((now) => (now.includes(id) ? now.filter((each) => each !== id) : [...now, id]));
  return (
    <div className="flex w-full max-w-72 flex-col gap-2">
      {cards.map((card) => (
        <TaskCard
          key={card.id}
          title={card.title}
          project={card.project}
          checkLabel="Mark as done"
          selected={picked.includes(card.id)}
          onClick={() => toggle(card.id)}
        />
      ))}
      {picked.length > 0 ? (
        <TaskSelectionBar count={`${picked.length} selected`} className="static mt-2 translate-x-0 self-start">
          <IconButton size="xs" variant="quiet" aria-label="Delete selected">
            <Trash2Icon />
          </IconButton>
          <IconButton size="xs" variant="quiet" aria-label="Clear selection" onClick={() => setPicked([])}>
            <XIcon />
          </IconButton>
        </TaskSelectionBar>
      ) : null}
    </div>
  );
}
