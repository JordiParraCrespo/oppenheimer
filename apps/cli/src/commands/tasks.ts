import { TASK_PRIORITIES, TASK_STATUSES } from '@oppenheimer/shared/schemas/task';
import { Command, Option } from 'commander';
import type { Task, TaskPage, TaskPriority, TaskStatus } from '../lib/api-types';
import type { ApiClient } from '../lib/client';
import { contextFor } from '../lib/context';
import { formatDate, render, style, table, warn } from '../lib/output';
import { resolveProject } from '../lib/resolve';

/** The largest page `GET /tasks` answers: the list reads as few as it can. */
const LIST_PAGE_SIZE = 200;
/** How far `list` walks: two thousand tasks; past them it says it stopped. */
const LIST_PAGES_MAX = 10;

/**
 * The tasks the filter keeps, in board order, read page after page by the
 * cursor each page hands back, up to `LIST_PAGES_MAX` pages: `total` is how
 * many the API holds, so a walk that stopped there can say so. A page after
 * the first that fails ends the walk with what it read and the error, rather
 * than dropping those tasks; the first page failing fails the command.
 */
async function walkTasks(
  client: ApiClient,
  query: { projectId?: string; status?: string },
): Promise<{ tasks: Task[]; total: number; failure?: unknown }> {
  const tasks: Task[] = [];
  const seen = new Set<string>();
  let total = 0;
  let cursor: string | undefined;
  for (let page = 0; page < LIST_PAGES_MAX; page += 1) {
    let answer: TaskPage;
    try {
      answer = await client.get<TaskPage>('/tasks', {
        query: { ...query, limit: LIST_PAGE_SIZE, cursor },
      });
    } catch (failure) {
      if (page === 0) throw failure;
      return { tasks, total, failure };
    }
    total = answer.meta.total;
    // A task a move pushed onto the next page is listed once.
    for (const task of answer.data) {
      if (!seen.has(task.id)) {
        seen.add(task.id);
        tasks.push(task);
      }
    }
    if (!answer.meta.nextCursor) break;
    cursor = answer.meta.nextCursor;
  }
  return { tasks, total };
}

/** Plan's tasks. */
export function tasksCommand(): Command {
  const tasks = new Command('tasks').description('Plan: the task board');

  tasks.addCommand(
    new Command('list')
      .alias('ls')
      .description('List tasks')
      .option('--project <project>', 'Only this project’s (name or id)')
      .addOption(
        new Option('--status <status>', 'Only tasks in this column').choices(TASK_STATUSES),
      )
      .action(async function (this: Command) {
        const options = this.opts<{ project?: string; status?: TaskStatus }>();
        const context = contextFor(this);
        const projectId = options.project
          ? (await resolveProject(context.client, options.project)).id
          : undefined;
        const {
          tasks: list,
          total,
          failure,
        } = await walkTasks(context.client, {
          projectId,
          status: options.status,
        });
        if (failure) {
          const reason = failure instanceof Error ? failure.message : String(failure);
          warn(`Listed ${list.length} of ${total} tasks; reading the next page failed: ${reason}`);
        } else if (list.length < total) {
          warn(`Listed ${list.length} of ${total} tasks; narrow with --project or --status.`);
        }
        render(context.json, list, () =>
          table(
            list,
            [
              { header: 'ID', value: (task) => task.id },
              { header: 'STATUS', value: (task) => task.status },
              { header: 'TITLE', value: (task) => task.title },
              { header: 'DUE', value: (task) => task.dueDate ?? '—' },
              { header: 'PRIORITY', value: (task) => task.priority ?? '—' },
              { header: 'SESSIONS', value: (task) => String(task.sessions.length) },
              { header: 'CREATED', value: (task) => formatDate(task.createdAt) },
            ],
            'No tasks.',
          ),
        );
      }),
  );

  tasks.addCommand(
    new Command('add')
      .description('Add a task')
      .argument('<title...>', 'What needs doing')
      .option('--project <project>', 'Project it belongs to (name or id)')
      .option('--notes <notes>', 'Notes')
      .addOption(new Option('--status <status>', 'Column').choices(TASK_STATUSES).default('todo'))
      .option('--due <YYYY-MM-DD>', 'Due date')
      .addOption(new Option('--priority <priority>', 'Priority').choices(TASK_PRIORITIES))
      .action(async function (this: Command, words: string[]) {
        const options = this.opts<{
          project?: string;
          notes?: string;
          status: TaskStatus;
          due?: string;
          priority?: TaskPriority;
        }>();
        const context = contextFor(this);
        const projectId = options.project
          ? (await resolveProject(context.client, options.project)).id
          : undefined;
        const task = await context.client.post<Task>('/tasks', {
          body: {
            title: words.join(' '),
            notes: options.notes,
            status: options.status,
            projectId,
            dueDate: options.due,
            priority: options.priority,
          },
        });
        render(
          context.json,
          task,
          () => `${style.green('✓')} Added ${style.bold(task.title)} (${task.id}).`,
        );
      }),
  );

  tasks.addCommand(
    new Command('move')
      .description('Move a task to another column, at its top')
      .argument('<id>', 'Task id')
      .addOption(new Option('--to <status>', 'Column').choices(TASK_STATUSES).makeOptionMandatory())
      .action(async function (this: Command, id: string) {
        const { to } = this.opts<{ to: TaskStatus }>();
        const context = contextFor(this);
        const task = await context.client.post<Task>(`/tasks/${id}/move`, {
          body: { status: to, afterTaskId: null },
        });
        render(context.json, task, () => `${style.green('✓')} ${task.title} → ${task.status}.`);
      }),
  );

  return tasks;
}
