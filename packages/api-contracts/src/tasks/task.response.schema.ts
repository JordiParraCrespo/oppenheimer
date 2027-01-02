import { TASK_ORIGINS, TASK_PRIORITIES, TASK_STATUSES } from '@oppenheimer/shared';
import { calendarDateSchema, instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/** A session on a task. The console reads the session itself from its own list. */
export const taskSessionLinkResponseSchema = z
  .object({
    sessionId: uuidSchema,
    origin: z
      .enum(['started', 'linked'])
      .meta({ description: '`started` from this task, or `linked` to it afterwards.' }),
    linkedAt: instantSchema,
  })
  .meta({ id: 'TaskSessionLinkResponseDto' });

export const taskResponseSchema = z
  .object({
    id: uuidSchema,
    projectId: uuidSchema.meta({
      description: 'Always set: a task with no project is filed under the Unassigned one.',
    }),
    milestoneId: uuidSchema.nullable().optional().meta({ description: 'Null when it is in none.' }),
    status: z.enum(TASK_STATUSES),
    rank: z.string().meta({
      description:
        'Its place in the column. Compare byte by byte (not with a locale): the board is ordered by it.',
      example: 'V',
    }),
    title: z.string().meta({ example: 'Biometric unlock on Android' }),
    notes: z.string().meta({ description: 'Free text; empty when there are none.' }),
    dueDate: calendarDateSchema.nullable().optional().meta({
      description: 'A calendar day, read in the viewer’s timezone. Null when none is set.',
      example: '2026-10-07',
    }),
    dueTime: z.string().nullable().optional().meta({
      description: 'The time of day it is due, `HH:MM`; null when none is set.',
      example: '09:00',
    }),
    focusDate: calendarDateSchema.nullable().optional().meta({
      description:
        'The day the person means to work on it, apart from when it is due. To do lists it that day and every later one until it is done. Null when it has none.',
      example: '2026-10-06',
    }),
    offTodo: z.boolean().meta({
      description:
        'Taken off To do by its person: on no day’s list, whatever its due date, until it gets a TODO day again or its due date changes.',
      example: false,
    }),
    priority: z.enum(TASK_PRIORITIES).nullable().optional().meta({
      description:
        'How much it matters, most first: urgent, high, medium or low; null when it has none. It never changes the order of a column.',
    }),
    completedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it was completed; null while it is not Done.' }),
    blockedReason: z.string().nullable().optional().meta({
      description: 'Why the task waits on a person; null when it does not. Done clears it.',
      example: 'Waiting on the keystore fix for Pixel 6',
    }),
    blockedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it was blocked; null while it is not.' }),
    version: z.number().meta({
      description:
        'Goes up on every write. Send it back as `expectedVersion` to write only if nobody else has.',
      example: 3,
    }),
    origin: z.enum(TASK_ORIGINS).meta({
      description:
        'Who made it: `person` in the console, `agent` from a bot or a call on an API token or an OAuth grant (the MCP server, the CLI).',
      example: 'person',
    }),
    triagedAt: instantSchema.nullable().optional().meta({
      description:
        'When its person took it up: made it, gave it a TODO day, started or linked a session on it, or dismissed it from the Inbox. Null while a task an agent made waits in the Inbox.',
    }),
    sessions: z.array(taskSessionLinkResponseSchema).meta({ description: 'Oldest first.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'TaskResponseDto' });

/** What starting a session from a task answers: the task as it now is, and the session. */
export const startTaskSessionResponseSchema = z
  .object({
    task: taskResponseSchema,
    sessionId: uuidSchema,
    hints: z.array(z.string()).meta({
      description:
        'What the control plane could not do just now: `host_offline` when the session waits for its host.',
    }),
  })
  .meta({ id: 'StartTaskSessionResponseDto' });

export const taskColumnPageMetaSchema = z
  .object({
    total: z.number().int().meta({
      description:
        'How many tasks the whole column holds under the same filters: the column’s count.',
    }),
    limit: z.number().int().meta({ description: 'Tasks per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, for the same column, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'TaskColumnPageMetaDto' });

/** One page of a board column, in board order. */
export const taskColumnPageResponseSchema = pageSchema(
  taskResponseSchema,
  taskColumnPageMetaSchema,
).meta({ id: 'TaskColumnPageResponseDto' });

export const taskListPageMetaSchema = z
  .object({
    total: z.number().int().meta({ description: 'How many tasks match the filters in all.' }),
    limit: z.number().int().meta({ description: 'Tasks per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'TaskListPageMetaDto' });

/** One page of the tasks, in board order. */
export const taskListPageResponseSchema = pageSchema(
  taskResponseSchema,
  taskListPageMetaSchema,
).meta({ id: 'TaskListPageResponseDto' });

/** How many tasks a project or a milestone holds, and how many are done. */
export const taskTallySchema = z
  .object({
    total: z.number().int(),
    done: z.number().int(),
  })
  .meta({ id: 'TaskTallyDto' });

export const projectTaskTallySchema = taskTallySchema
  .extend({
    projectId: uuidSchema,
  })
  .meta({ id: 'ProjectTaskTallyDto' });

export const milestoneTaskTallySchema = taskTallySchema
  .extend({
    milestoneId: uuidSchema,
  })
  .meta({ id: 'MilestoneTaskTallyDto' });

/** The workspace's tasks counted by project and by milestone. */
export const taskBreakdownResponseSchema = z
  .object({
    total: z.number().int().meta({ description: 'Every task of the workspace.' }),
    projects: z
      .array(projectTaskTallySchema)
      .meta({ description: 'One row per project that holds a task.' }),
    milestones: z
      .array(milestoneTaskTallySchema)
      .meta({ description: 'One row per milestone that holds a task.' }),
  })
  .meta({ id: 'TaskBreakdownResponseDto' });

/** The board header's counts under the board's filter. */
export const taskCountsResponseSchema = z
  .object({
    open: z.number().int().meta({ description: 'Tasks not done: every column but Done.' }),
    doing: z.number().int().meta({ description: 'Tasks in progress.' }),
    done: z.number().int().meta({ description: 'Tasks done.' }),
    overdue: z.number().int().meta({
      description: 'Open tasks due before `today`. A task due on `today` is not overdue.',
    }),
  })
  .meta({ id: 'TaskCountsResponseDto' });
