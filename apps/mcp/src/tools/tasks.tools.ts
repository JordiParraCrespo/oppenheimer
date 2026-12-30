import {
  TASK_LIST_PAGE_MAX,
  TASK_NOTES_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { defineTool } from './tool';

/** `list_tasks`'s arguments as `GET /tasks` reads them. */
export function listTasksQuery(args: {
  project_id?: string;
  status?: (typeof TASK_STATUSES)[number][];
  cursor?: string;
  limit?: number;
}) {
  return {
    projectId: args.project_id,
    status: args.status?.length ? args.status.join(',') : undefined,
    cursor: args.cursor,
    limit: args.limit ?? 50,
  };
}

export const taskTools = [
  defineTool({
    name: 'list_tasks',
    title: 'List tasks',
    description:
      'List the Plan board’s tasks a page at a time, in board order: id, title, status (todo, doing, review, done), project, due date and priority (urgent, high, medium, low, or null for none) in `data`; `meta.total` is how many match in all. While `meta.nextCursor` is not null there are more: pass it as `cursor` for the next page, until you have read what you need.',
    requiredScopes: ['tasks:read'],
    inputSchema: z.object({
      project_id: z.string().uuid().optional().describe('Only this project’s tasks'),
      status: z
        .array(z.enum(TASK_STATUSES))
        .min(1)
        .optional()
        .describe('Only tasks in these columns'),
      cursor: z.string().max(512).optional().describe('A page’s `meta.nextCursor`, for the next'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(TASK_LIST_PAGE_MAX)
        .optional()
        .describe(`Page size, max ${TASK_LIST_PAGE_MAX}`),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true },
    handler: (args, { client }) => client.get('/tasks', listTasksQuery(args)),
  }),

  defineTool({
    name: 'create_task',
    title: 'Create a task',
    description: 'Add a task to the Plan board.',
    requiredScopes: ['tasks:write'],
    inputSchema: z.object({
      title: z.string().trim().min(1).max(TASK_TITLE_MAX),
      notes: z.string().max(TASK_NOTES_MAX).optional(),
      status: z.enum(TASK_STATUSES).optional(),
      project_id: z.string().uuid().optional(),
      due_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      priority: z
        .enum(TASK_PRIORITIES)
        .optional()
        .describe('urgent, high, medium or low; leave it off unless it was asked for'),
    }),
    handler: (args, { client }) =>
      client.post('/tasks', {
        title: args.title,
        notes: args.notes,
        status: args.status,
        projectId: args.project_id,
        dueDate: args.due_date,
        priority: args.priority,
      }),
  }),

  defineTool({
    name: 'move_task',
    title: 'Move a task',
    description:
      'Move a task to another column of the board (todo, doing, review, done), at its top.',
    requiredScopes: ['tasks:write'],
    inputSchema: z.object({
      task_id: z.string().uuid(),
      status: z.enum(TASK_STATUSES),
    }),
    annotations: { idempotentHint: true },
    handler: ({ task_id, status }, { client }) =>
      client.post(`/tasks/${task_id}/move`, { status, afterTaskId: null }),
  }),
];
