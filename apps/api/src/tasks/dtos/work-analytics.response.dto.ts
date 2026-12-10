import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** A duration's median and 75th percentile, in hours; null when nothing was measured. */
export class WorkDurationDto {
  @ApiPropertyOptional({ nullable: true, type: Number })
  medianHours!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  p75Hours!: number | null;

  @ApiProperty({ description: 'How many durations the figures are of.' })
  count!: number;
}

export class WorkOnTimeDto {
  @ApiProperty({ description: 'Completed on or before the due date they had then.' })
  onTime!: number;

  @ApiProperty({ description: 'Completed tasks that had a due date.' })
  withDueDate!: number;
}

export class WorkCostPerCompletedDto {
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'The range’s cost at API prices of the sessions on the tasks it completed, per task completed.',
  })
  costUsd!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['none_completed', 'not_measured', 'no_price'],
    description:
      'Why there is no figure: nothing completed, no session on them reported tokens, or none of their models has a price.',
  })
  reason!: 'none_completed' | 'not_measured' | 'no_price' | null;
}

export class WorkStageWeekDto {
  @ApiProperty({ description: 'The Monday the week starts on, `YYYY-MM-DD`.' })
  weekStart!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Median hours in To do of the tasks that left it that week.',
  })
  todo!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  doing!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  review!: number | null;

  @ApiProperty({ description: 'How many moves out of a column the week’s medians are of.' })
  moves!: number;
}

export class WorkMilestoneDto {
  @ApiProperty({ format: 'uuid' })
  milestoneId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty()
  done!: number;

  @ApiProperty()
  total!: number;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date' })
  targetDate!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    description: 'When it reaches 100% at the last four weeks’ pace; null with no pace.',
  })
  projectedDate!: string | null;

  @ApiProperty({ description: 'Projected past its target, or its target passed with work left.' })
  late!: boolean;

  @ApiProperty({ description: 'Tasks completed per week over the last four weeks.' })
  pacePerWeek!: number;
}

export class WorkTodoDayDto {
  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Tasks planned for the day or due that day; null before TODO days were logged.',
  })
  planned!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Of those, done that day.' })
  done!: number | null;
}

/** One project's or milestone's row of the table. */
export class WorkRowDto {
  @ApiProperty({ format: 'uuid', description: 'The project’s or the milestone’s id.' })
  id!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'A milestone’s name; null for a project, and for a milestone since deleted.',
  })
  name!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'A milestone’s project; null for a project row.',
  })
  projectId!: string | null;

  @ApiProperty()
  completed!: number;

  @ApiProperty({ type: WorkDurationDto })
  cycleTime!: WorkDurationDto;

  @ApiProperty()
  reopened!: number;

  @ApiProperty({ description: 'Due dates moved later or off, and milestone targets moved.' })
  slipped!: number;

  @ApiProperty({ description: 'Your attended time on its sessions over the range, in seconds.' })
  attendedSeconds!: number;

  @ApiProperty({ description: 'Its sessions’ tokens over the range.' })
  tokens!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Its sessions’ cost at API prices; null when no tokens had a price.',
  })
  costUsd!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  costPerCompletedUsd!: number | null;
}

export class WorkTilesDto {
  @ApiProperty()
  completed!: number;

  @ApiProperty()
  created!: number;

  @ApiProperty({ type: WorkDurationDto, description: 'From creation to completion.' })
  cycleTime!: WorkDurationDto;

  @ApiProperty()
  reopened!: number;

  @ApiProperty({ description: 'Open tasks blocked now, whatever the range.' })
  blockedNow!: number;

  @ApiProperty({ type: WorkOnTimeDto })
  onTime!: WorkOnTimeDto;

  @ApiProperty({ description: 'Completions an agent made.' })
  doneByAgents!: number;

  @ApiProperty({ type: WorkCostPerCompletedDto })
  costPerCompleted!: WorkCostPerCompletedDto;
}

/** `GET /plan/analytics`: Analytics' Work tab over a range. */
export class WorkAnalyticsResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty({ example: 'Europe/Madrid' })
  timeZone!: string;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  projectId!: string | null;

  @ApiProperty({ type: [String], description: 'Every day of the range, oldest first.' })
  days!: string[];

  @ApiProperty({ type: [String], description: 'The Mondays of the weeks the range touches.' })
  weeks!: string[];

  @ApiProperty({
    description:
      'More tasks qualified than one read follows; the figures are of the first ones only.',
  })
  truncated!: boolean;

  @ApiProperty({ type: WorkTilesDto })
  tiles!: WorkTilesDto;

  @ApiProperty({ type: [Number], description: 'Per day, in the order of `days`.' })
  createdByDay!: number[];

  @ApiProperty({ type: [Number] })
  completedByPersonByDay!: number[];

  @ApiProperty({ type: [Number] })
  completedByAgentByDay!: number[];

  @ApiProperty({ type: [WorkStageWeekDto], description: 'Per week, in the order of `weeks`.' })
  stages!: WorkStageWeekDto[];

  @ApiProperty({ type: [WorkMilestoneDto], description: 'Open milestones, late ones first.' })
  milestones!: WorkMilestoneDto[];

  @ApiProperty()
  milestonesTruncated!: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    description: 'The first day TODO days were logged in the workspace; null for none yet.',
  })
  todoMeasuredFrom!: string | null;

  @ApiProperty({ type: [WorkTodoDayDto] })
  todo!: WorkTodoDayDto[];

  @ApiProperty({ type: [WorkRowDto] })
  projects!: WorkRowDto[];

  @ApiProperty({ type: [WorkRowDto] })
  milestoneRows!: WorkRowDto[];
}
