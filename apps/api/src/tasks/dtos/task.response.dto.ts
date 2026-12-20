import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { nullableEnum, PaginatedResponseDto } from '@oppenheimer/backend-core';
import {
  TASK_ORIGINS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskOrigin,
  type TaskPriority,
  type TaskStatus,
} from '@oppenheimer/shared';

/** A session on a task. The console reads the session itself from its own list. */
export class TaskSessionLinkResponseDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({
    enum: ['started', 'linked'],
    description: '`started` from this task, or `linked` to it afterwards.',
  })
  origin!: 'started' | 'linked';

  @ApiProperty({ type: String, format: 'date-time' })
  linkedAt!: string;
}

export class TaskResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Always set: a task with no project is filed under the Unassigned one.',
  })
  projectId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  milestoneId!: string | null;

  @ApiProperty({ enum: TASK_STATUSES })
  status!: TaskStatus;

  @ApiProperty({
    description:
      'Its place in the column. Compare byte by byte (not with a locale): the board is ordered by it.',
    example: 'V',
  })
  rank!: string;

  @ApiProperty({ example: 'Biometric unlock on Android' })
  title!: string;

  @ApiProperty({ description: 'Free text; empty when there are none.' })
  notes!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    description: 'A calendar day, read in the viewer’s timezone.',
    example: '2026-10-07',
  })
  dueDate!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, example: '09:00' })
  dueTime!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    description:
      'The day the person means to work on it, apart from when it is due. To do lists it that day and every later one until it is done.',
    example: '2026-10-06',
  })
  focusDate!: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      'Taken off To do by its person: on no day’s list, whatever its due date, until it gets a TODO day again or its due date changes.',
    example: false,
  })
  offTodo!: boolean;

  @ApiPropertyOptional({
    ...nullableEnum(TASK_PRIORITIES),
    description:
      'How much it matters, most first: urgent, high, medium or low; null when it has none. It never changes the order of a column.',
  })
  priority!: TaskPriority | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' })
  completedAt!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Why the task waits on a person; null when it does not. Done clears it.',
    example: 'Waiting on the keystore fix for Pixel 6',
  })
  blockedReason!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' })
  blockedAt!: string | null;

  @ApiProperty({
    description:
      'Goes up on every write. Send it back as `expectedVersion` to write only if nobody else has.',
    example: 3,
  })
  version!: number;

  @ApiProperty({
    enum: TASK_ORIGINS,
    description:
      'Who made it: `person` in the console, `agent` from a bot or a call on an API token or an OAuth grant (the MCP server, the CLI).',
    example: 'person',
  })
  origin!: TaskOrigin;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date-time',
    description:
      'When its person took it up: made it, gave it a TODO day, started or linked a session on it, or dismissed it from the Inbox. Null while a task an agent made waits in the Inbox.',
  })
  triagedAt!: string | null;

  @ApiProperty({ type: [TaskSessionLinkResponseDto], description: 'Oldest first.' })
  sessions!: TaskSessionLinkResponseDto[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

/** What starting a session from a task answers: the task as it now is, and the session. */
export class StartTaskSessionResponseDto {
  @ApiProperty({ type: TaskResponseDto })
  task!: TaskResponseDto;

  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({
    type: [String],
    description:
      'What the control plane could not do just now: `host_offline` when the session waits for its host.',
  })
  hints!: string[];
}

export class TaskColumnPageMetaDto {
  @ApiProperty({
    type: 'integer',
    description:
      'How many tasks the whole column holds under the same filters: the column’s count.',
  })
  total!: number;

  @ApiProperty({ type: 'integer', description: 'Tasks per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor`, for the same column, for the page after this one. Null on the last page.',
  })
  nextCursor!: string | null;
}

/** One page of a board column, in board order. */
export class TaskColumnPageResponseDto extends PaginatedResponseDto(
  TaskResponseDto,
  TaskColumnPageMetaDto,
) {}

export class TaskListPageMetaDto {
  @ApiProperty({ type: 'integer', description: 'How many tasks match the filters in all.' })
  total!: number;

  @ApiProperty({ type: 'integer', description: 'Tasks per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
  })
  nextCursor!: string | null;
}

/** One page of the tasks, in board order. */
export class TaskListPageResponseDto extends PaginatedResponseDto(
  TaskResponseDto,
  TaskListPageMetaDto,
) {}

/** How many tasks a project or a milestone holds, and how many are done. */
class TaskTallyDto {
  @ApiProperty({ type: 'integer' })
  total!: number;

  @ApiProperty({ type: 'integer' })
  done!: number;
}

class ProjectTaskTallyDto extends TaskTallyDto {
  @ApiProperty({ format: 'uuid' })
  projectId!: string;
}

class MilestoneTaskTallyDto extends TaskTallyDto {
  @ApiProperty({ format: 'uuid' })
  milestoneId!: string;
}

/** The workspace's tasks counted by project and by milestone. */
export class TaskBreakdownResponseDto {
  @ApiProperty({ type: 'integer', description: 'Every task of the workspace.' })
  total!: number;

  @ApiProperty({
    type: [ProjectTaskTallyDto],
    description: 'One row per project that holds a task.',
  })
  projects!: ProjectTaskTallyDto[];

  @ApiProperty({
    type: [MilestoneTaskTallyDto],
    description: 'One row per milestone that holds a task.',
  })
  milestones!: MilestoneTaskTallyDto[];
}

/** The board header's counts under the board's filter. */
export class TaskCountsResponseDto {
  @ApiProperty({ type: 'integer', description: 'Tasks not done: every column but Done.' })
  open!: number;

  @ApiProperty({ type: 'integer', description: 'Tasks in progress.' })
  doing!: number;

  @ApiProperty({ type: 'integer', description: 'Tasks done.' })
  done!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Open tasks due before `today`. A task due on `today` is not overdue.',
  })
  overdue!: number;
}
