import {
  milestoneTaskTallySchema,
  projectTaskTallySchema,
  startTaskSessionResponseSchema,
  taskBreakdownResponseSchema,
  taskColumnPageMetaSchema,
  taskColumnPageResponseSchema,
  taskCountsResponseSchema,
  taskListPageMetaSchema,
  taskListPageResponseSchema,
  taskResponseSchema,
  taskSessionLinkResponseSchema,
  taskTallySchema,
} from '@oppenheimer/api-contracts/tasks';
import { createZodDto } from 'nestjs-zod';

/** A session on a task. The console reads the session itself from its own list. */
export class TaskSessionLinkResponseDto extends createZodDto(taskSessionLinkResponseSchema) {}

export class TaskResponseDto extends createZodDto(taskResponseSchema) {}

/** What starting a session from a task answers: the task as it now is, and the session. */
export class StartTaskSessionResponseDto extends createZodDto(startTaskSessionResponseSchema) {}

export class TaskColumnPageMetaDto extends createZodDto(taskColumnPageMetaSchema) {}

/** One page of a board column, in board order. */
export class TaskColumnPageResponseDto extends createZodDto(taskColumnPageResponseSchema) {}

export class TaskListPageMetaDto extends createZodDto(taskListPageMetaSchema) {}

/** One page of the tasks, in board order. */
export class TaskListPageResponseDto extends createZodDto(taskListPageResponseSchema) {}

/** How many tasks a project or a milestone holds, and how many are done. */
export class TaskTallyDto extends createZodDto(taskTallySchema) {}

export class ProjectTaskTallyDto extends createZodDto(projectTaskTallySchema) {}

export class MilestoneTaskTallyDto extends createZodDto(milestoneTaskTallySchema) {}

/** The workspace's tasks counted by project and by milestone. */
export class TaskBreakdownResponseDto extends createZodDto(taskBreakdownResponseSchema) {}

/** The board header's counts under the board's filter. */
export class TaskCountsResponseDto extends createZodDto(taskCountsResponseSchema) {}
