import { walkPages } from '@oppenheimer/shared/paging';
import {
  TASK_LIST_PAGE_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_WALK_PAGES_MAX,
} from '@oppenheimer/shared/schemas/task';
import { Command, Option } from 'commander';
import type { Task, TaskPage, TaskPriority, TaskStatus } from '../lib/api-types';
import type { ApiClient } from '../lib/client';
import { contextFor } from '../lib/context';
import { formatDate, render, style, table, warn } from '../lib/output';
import { resolveProject } from '../lib/resolve';

/**
 * The tasks the filter keeps, in board order, by the walk the console takes
 * (`@oppenheimer/shared/paging`): at the largest page, up to
 * `TASK_WALK_PAGES_MAX` pages, each task once. `total` is how many the API
 * holds, so a walk that stopped at its bound can say so; a later page
 * failing keeps what was read and says it stopped there.
 */
async function walkTasks(client: ApiClient, query: { projectId?: string; status?: string }) {
  let total = 0;
  const walk = await walkPages({
    readPage: async (cursor?: string) => {
      const answer = await client.get<TaskPage>('/tasks', {
        query: { ...query, limit: TASK_LIST_PAGE_MAX, cursor },
      });
      total = answer.meta.total;
      return { items: answer.data, next: answer.meta.nextCursor };
    },
    maxPages: TASK_WALK_PAGES_MAX,
    keyOf: (task: Task) => task.id,
  });
  return { ...walk, total };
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
          items: list,
          total,
          stoppedShort,
        } = await walkTasks(context.client, {
          projectId,
          status: options.status,
        });
        if (stoppedShort?.reason === 'failed') {
          const { cause } = stoppedShort;
          const reason = cause instanceof Error ? cause.message : String(cause);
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
