import { useNow } from '@oppenheimer/design-system-mobile';
import { Button } from '@oppenheimer/design-system-mobile/button';
import { Select } from '@oppenheimer/design-system-mobile/select';
import { Text } from '@oppenheimer/design-system-mobile/text';
import {
  type BoardCounts,
  type BoardFilter,
  cardView,
  sessionLineOf,
  type TaskEntity,
} from '@oppenheimer/frontend-consumer';
import {
  useBoardColumn,
  useHosts,
  useMilestones,
  useMilestonesStoppedShort,
  useProjects,
  useProjectsStoppedShort,
  useSessions,
  useTaskCounts,
} from '@oppenheimer/frontend-consumer/react';
import { todayIn } from '@oppenheimer/frontend-core';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { ListGroup } from '@oppenheimer/frontend-mobile';
import { TASK_STATUSES } from '@oppenheimer/shared/schemas/task';
import { Link } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { SessionChip } from '../components/session-chip';
import { TaskRow } from '../components/task-row';
import { TaskRowSkeleton } from '../components/task-row-skeleton';
import { cardContext } from '../lib/card-context';
import { type Read, readsState, retryFailed } from '../lib/reads';
import { AddTask } from './add-task';
import { TaskCheck } from './task-check';

const ALL = 'all';
const DAY_TICK_MS = 60_000;

/** A board column's read as `readsState` takes it: failed only when its first page failed. */
function columnRead(read: ReturnType<typeof useBoardColumn>): Read {
  return {
    isPending: read.pending,
    isError: read.failed !== null,
    data: read.column ?? undefined,
    refetch: read.retry,
  };
}

/**
 * Plan on the phone: the console's board as one list, its four columns in
 * order, each read a page at a time from the API with Show more at its foot
 * (a page that fails says so there, with Try again, keeping the rows read),
 * narrowed to a project with the system's picker, the counts under the
 * title (counted by the API; left out until they answer, and a read of
 * them that failed says so with Try again), and Add task
 * at the foot of Not started, filing the task where the board is looking.
 * The board waits for each column's first page and for the projects and
 * milestones that name each row, and fails with them, rather than drawing an
 * empty column or rows without where they are filed.
 * It waits for the sessions too, so chips do not pop in after the rows; a
 * sessions read that failed says so under the counts, with Try again, so
 * rows without a session chip are not taken for tasks no session works on.
 */
export function PlanBoard() {
  const { t, i18n } = useTranslation();
  const [project, setProject] = useState<string>(ALL);
  const filter: BoardFilter = project === ALL ? {} : { projectIds: [project] };
  const today = todayIn(useNow(DAY_TICK_MS));
  const reads = {
    todo: useBoardColumn('todo', filter),
    doing: useBoardColumn('doing', filter),
    review: useBoardColumn('review', filter),
    done: useBoardColumn('done', filter),
  };
  const countsRead = useTaskCounts(filter, today);
  const counts = countsRead.data;
  const projectsRead = useProjects();
  const milestonesShort = useMilestonesStoppedShort();
  // More projects or milestones than a walk reads, or a page of one failed: what the
  // picker and the cards name is not all.
  const listsShort = useProjectsStoppedShort() ?? milestonesShort;
  const resolveError = useErrorMessage();
  const milestonesRead = useMilestones();
  const sessionsRead = useSessions();
  const { data: hosts } = useHosts();
  const projects = projectsRead.data;
  const milestones = milestonesRead.data;
  const board = [
    ...TASK_STATUSES.map((status) => columnRead(reads[status])),
    projectsRead,
    milestonesRead,
  ];
  const boardState = readsState(board);
  const sessionsState = readsState([sessionsRead]);
  const locale = i18n.resolvedLanguage ?? 'en';

  const picker = (
    <View className="flex-row items-center justify-between px-4 pt-2">
      <Select
        value={project}
        options={[
          { label: t('sessions.filters.shownAll'), value: ALL },
          ...(projects ?? []).map((row) => ({
            label: row.isUnassigned ? t('tasks.sidebar.unassigned') : row.name,
            value: row.id,
          })),
        ]}
        onValueChange={setProject}
      />
    </View>
  );

  if (boardState === 'pending' || sessionsState === 'pending') {
    return (
      <View aria-busy>
        {picker}
        <ListGroup title={t('tasks.columns.todo')} count={null}>
          {[0, 1, 2].map((index) => (
            <TaskRowSkeleton key={index} first={index === 0} />
          ))}
        </ListGroup>
      </View>
    );
  }

  if (boardState === 'failed') {
    return (
      <View className="items-start gap-3 px-5 pt-6">
        <Text variant="body" tone="destructive">
          {t('tasks.board.loadFailed')}
        </Text>
        <Button variant="outline" onPress={() => retryFailed(board)}>
          <Text>{t('common.retry')}</Text>
        </Button>
      </View>
    );
  }

  const sessionsById = new Map((sessionsRead.data ?? []).map((session) => [session.id, session]));
  const hostsById = new Map((hosts ?? []).map((host) => [host.id, host]));
  const context = cardContext({
    filter,
    today,
    locale,
    words: {
      today: t('tasks.dates.today'),
      tomorrow: t('tasks.dates.tomorrow'),
      yesterday: t('tasks.dates.yesterday'),
    },
    projects: projects ?? [],
    milestones: milestones ?? [],
  });

  const row = (task: TaskEntity, index: number) => {
    const line = sessionLineOf(task, sessionsById, hostsById);
    const view = cardView(task, context);
    const filed = [view.projectName, view.milestoneName].filter(Boolean).join(' · ');
    return (
      <Link key={task.id} href={`/tasks/${task.id}`} asChild>
        <Pressable accessibilityRole="button" className="active:bg-surface-hover">
          <TaskRow
            first={index === 0}
            title={view.title}
            done={view.done}
            filed={filed || null}
            due={view.due ? { text: view.due, tone: view.dueTone } : null}
            check={<TaskCheck task={task} />}
            session={
              line && !task.isDone ? (
                <Link href={`/sessions/${line.sessionId}`} asChild>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={t('tasks.card.openSession', { name: line.name })}
                  >
                    <SessionChip
                      state={line.state}
                      word={t(`tasks.sessionState.${line.state}`)}
                      name={line.name}
                      others={line.others}
                    />
                  </Pressable>
                </Link>
              ) : null
            }
          />
        </Pressable>
      </Link>
    );
  };

  return (
    <View className="flex-1">
      {picker}
      {listsShort ? (
        <Text variant="caption" tone="destructive" className="px-5 pt-2">
          {resolveError(listsShort).message}
        </Text>
      ) : null}
      <TaskCounts
        counts={counts}
        failed={countsRead.isError}
        onRetry={() => countsRead.refetch()}
      />
      {sessionsState === 'failed' ? (
        <View className="flex-row items-center gap-3 px-5 pt-2">
          <Text variant="caption" tone="destructive" className="flex-1">
            {t('sessions.sidebar.loadFailed')}
          </Text>
          <Button variant="outline" size="sm" onPress={() => sessionsRead.refetch()}>
            <Text>{t('common.retry')}</Text>
          </Button>
        </View>
      ) : null}
      <View className="pb-6">
        {TASK_STATUSES.map((status) => {
          const column = reads[status].column;
          if (!column) return null;
          if (status !== 'todo' && column.tasks.length === 0 && !column.hasMore) return null;
          return (
            <ListGroup key={status} title={t(`tasks.columns.${status}`)} count={column.total}>
              {column.tasks.map(row)}
              {status === 'todo' ? (
                <AddTask
                  filter={filter}
                  milestones={milestones ?? []}
                  projects={projects ?? []}
                  first={column.tasks.length === 0}
                />
              ) : null}
              <ColumnFoot column={column} />
            </ListGroup>
          );
        })}
      </View>
    </View>
  );
}

/** The counts under the title: nothing until they answer, and a failed read with Try again. */
function TaskCounts({
  counts,
  failed,
  onRetry,
}: {
  counts: BoardCounts | undefined;
  failed: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (counts) {
    return (
      <Text variant="caption" className="px-5 pt-2">
        {[
          `${counts.open} ${t('tasks.board.stats.open')}`,
          `${counts.doing} ${t('tasks.board.stats.doing')}`,
          `${counts.done} ${t('tasks.board.stats.done')}`,
        ].join(' · ')}
        {counts.overdue > 0 ? (
          <Text variant="caption" tone="destructive">
            {` · ${counts.overdue} ${t('tasks.board.stats.overdue')}`}
          </Text>
        ) : null}
      </Text>
    );
  }
  if (!failed) return null;
  return (
    <View className="flex-row items-center gap-3 px-5 pt-2">
      <Text variant="caption" tone="destructive" className="flex-1">
        {t('tasks.board.countsFailed')}
      </Text>
      <Button variant="outline" size="sm" onPress={onRetry}>
        <Text>{t('common.retry')}</Text>
      </Button>
    </View>
  );
}

/** A column's foot: Show more while it has another page, or that the page failed. */
function ColumnFoot({
  column,
}: {
  column: NonNullable<ReturnType<typeof useBoardColumn>['column']>;
}) {
  const { t } = useTranslation();
  if (column.moreError) {
    return (
      <View className="flex-row items-center gap-3 border-t border-border-subtle px-4 py-3">
        <Text variant="caption" tone="destructive" className="flex-1">
          {t('tasks.board.moreFailed')}
        </Text>
        <Button variant="outline" size="sm" onPress={column.showMore}>
          <Text>{t('common.retry')}</Text>
        </Button>
      </View>
    );
  }
  if (!column.hasMore) return null;
  return (
    <Pressable
      onPress={column.showMore}
      disabled={column.loadingMore}
      accessibilityRole="button"
      className="border-t border-border-subtle px-4 py-3"
    >
      <Text variant="caption" tone="accent">
        {column.loadingMore ? t('tasks.board.loadingMore') : t('tasks.board.loadMore')}
      </Text>
    </Pressable>
  );
}
