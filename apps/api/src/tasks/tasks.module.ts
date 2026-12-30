import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { ProjectsModule } from '../projects/projects.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TaskFilingResolver } from './application/task-filing.resolver';
import { WorkTaskLogResolver } from './application/work-task-log.resolver';
import { CreateMilestoneCommandHandler } from './commands/create-milestone/create-milestone.command-handler';
import { CreateMilestoneHttpController } from './commands/create-milestone/create-milestone.http.controller';
import { CreateTaskCommandHandler } from './commands/create-task/create-task.command-handler';
import { CreateTaskHttpController } from './commands/create-task/create-task.http.controller';
import { DeleteMilestoneCommandHandler } from './commands/delete-milestone/delete-milestone.command-handler';
import { DeleteMilestoneHttpController } from './commands/delete-milestone/delete-milestone.http.controller';
import { DeleteTaskCommandHandler } from './commands/delete-task/delete-task.command-handler';
import { DeleteTaskHttpController } from './commands/delete-task/delete-task.http.controller';
import { LinkTaskSessionCommandHandler } from './commands/link-task-session/link-task-session.command-handler';
import { LinkTaskSessionHttpController } from './commands/link-task-session/link-task-session.http.controller';
import { MoveTaskCommandHandler } from './commands/move-task/move-task.command-handler';
import { MoveTaskHttpController } from './commands/move-task/move-task.http.controller';
import { StartTaskCloudSessionHttpController } from './commands/start-task-cloud-session/start-task-cloud-session.http.controller';
import { StartTaskSessionCommandHandler } from './commands/start-task-session/start-task-session.command-handler';
import { StartTaskSessionHttpController } from './commands/start-task-session/start-task-session.http.controller';
import { TriageTaskCommandHandler } from './commands/triage-task/triage-task.command-handler';
import { TriageTaskHttpController } from './commands/triage-task/triage-task.http.controller';
import { UnlinkTaskSessionCommandHandler } from './commands/unlink-task-session/unlink-task-session.command-handler';
import { UnlinkTaskSessionHttpController } from './commands/unlink-task-session/unlink-task-session.http.controller';
import { UpdateMilestoneCommandHandler } from './commands/update-milestone/update-milestone.command-handler';
import { UpdateMilestoneHttpController } from './commands/update-milestone/update-milestone.http.controller';
import { UpdateTaskCommandHandler } from './commands/update-task/update-task.command-handler';
import { UpdateTaskHttpController } from './commands/update-task/update-task.http.controller';
import { MilestoneMapper } from './database/milestone.mapper';
import { MilestoneOrmEntity } from './database/milestone.orm-entity';
import { MilestoneRepository } from './database/milestone.repository';
import { PlanEventMapper } from './database/plan-event.mapper';
import { PlanEventOrmEntity } from './database/plan-event.orm-entity';
import { PlanEventRepository } from './database/plan-event.repository';
import { TaskMapper } from './database/task.mapper';
import { TaskOrmEntity } from './database/task.orm-entity';
import { TaskRepository } from './database/task.repository';
import { TaskSessionOrmEntity } from './database/task-session.orm-entity';
import { TaskSessionRepository } from './database/task-session.repository';
import { WorkAnalyticsRepository } from './database/work-analytics.repository';
import { MilestoneResponseMapper } from './dtos/milestone-response.mapper';
import { PlanStatsResponseMapper } from './dtos/plan-stats-response.mapper';
import { TaskResponseMapper } from './dtos/task-response.mapper';
import { WorkAnalyticsResponseMapper } from './dtos/work-analytics-response.mapper';
import { FindMilestoneHttpController } from './queries/find-milestone/find-milestone.http.controller';
import { FindMilestoneQueryHandler } from './queries/find-milestone/find-milestone.query-handler';
import { FindMilestonesHttpController } from './queries/find-milestones/find-milestones.http.controller';
import { FindMilestonesQueryHandler } from './queries/find-milestones/find-milestones.query-handler';
import { FindPlanStatsHttpController } from './queries/find-plan-stats/find-plan-stats.http.controller';
import { FindPlanStatsQueryHandler } from './queries/find-plan-stats/find-plan-stats.query-handler';
import { FindPlanSummaryQueryHandler } from './queries/find-plan-summary/find-plan-summary.query-handler';
import { FindTaskHttpController } from './queries/find-task/find-task.http.controller';
import { FindTaskQueryHandler } from './queries/find-task/find-task.query-handler';
import { FindTaskBreakdownHttpController } from './queries/find-task-breakdown/find-task-breakdown.http.controller';
import { FindTaskBreakdownQueryHandler } from './queries/find-task-breakdown/find-task-breakdown.query-handler';
import { FindTaskColumnHttpController } from './queries/find-task-column/find-task-column.http.controller';
import { FindTaskColumnQueryHandler } from './queries/find-task-column/find-task-column.query-handler';
import { FindTaskCountsHttpController } from './queries/find-task-counts/find-task-counts.http.controller';
import { FindTaskCountsQueryHandler } from './queries/find-task-counts/find-task-counts.query-handler';
import { FindTasksHttpController } from './queries/find-tasks/find-tasks.http.controller';
import { FindTasksQueryHandler } from './queries/find-tasks/find-tasks.query-handler';
import { FindWorkAnalyticsHttpController } from './queries/find-work-analytics/find-work-analytics.http.controller';
import { FindWorkAnalyticsQueryHandler } from './queries/find-work-analytics/find-work-analytics.query-handler';
import { FindWorkMilestonesHttpController } from './queries/find-work-milestones/find-work-milestones.http.controller';
import { FindWorkMilestonesQueryHandler } from './queries/find-work-milestones/find-work-milestones.query-handler';
import {
  MILESTONE_REPOSITORY,
  PLAN_EVENT_REPOSITORY,
  TASK_REPOSITORY,
  TASK_SESSION_READER,
  WORK_ANALYTICS_READER,
} from './tasks.di-tokens';
import { TaskResource } from './tasks.resource';

const httpControllers = [
  FindTasksHttpController,
  FindTaskHttpController,
  CreateTaskHttpController,
  UpdateTaskHttpController,
  TriageTaskHttpController,
  MoveTaskHttpController,
  DeleteTaskHttpController,
  StartTaskSessionHttpController,
  StartTaskCloudSessionHttpController,
  LinkTaskSessionHttpController,
  UnlinkTaskSessionHttpController,
  FindMilestonesHttpController,
  FindMilestoneHttpController,
  CreateMilestoneHttpController,
  UpdateMilestoneHttpController,
  DeleteMilestoneHttpController,
  FindPlanStatsHttpController,
  FindWorkAnalyticsHttpController,
  FindWorkMilestonesHttpController,
  FindTaskColumnHttpController,
  FindTaskCountsHttpController,
  FindTaskBreakdownHttpController,
];

const commandHandlers: Provider[] = [
  CreateTaskCommandHandler,
  UpdateTaskCommandHandler,
  TriageTaskCommandHandler,
  MoveTaskCommandHandler,
  DeleteTaskCommandHandler,
  StartTaskSessionCommandHandler,
  LinkTaskSessionCommandHandler,
  UnlinkTaskSessionCommandHandler,
  CreateMilestoneCommandHandler,
  UpdateMilestoneCommandHandler,
  DeleteMilestoneCommandHandler,
];
const queryHandlers: Provider[] = [
  FindTasksQueryHandler,
  FindTaskQueryHandler,
  FindTaskColumnQueryHandler,
  FindTaskCountsQueryHandler,
  FindTaskBreakdownQueryHandler,
  FindMilestonesQueryHandler,
  FindMilestoneQueryHandler,
  FindPlanSummaryQueryHandler,
  FindPlanStatsQueryHandler,
  FindWorkAnalyticsQueryHandler,
  FindWorkMilestonesQueryHandler,
];

/**
 * Plan's board: tasks, milestones and the links from
 * a task to its sessions. A session is started through the sessions module's own
 * command on the bus, so this module knows no session internals; the console joins
 * a task's links to the sessions it already lists.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      TaskOrmEntity,
      MilestoneOrmEntity,
      TaskSessionOrmEntity,
      PlanEventOrmEntity,
    ]),
    AuthzKernelModule.forFeature([TaskResource]),
    // Whether a project can take a task, and the workspace's Unassigned project.
    ProjectsModule,
    // Stats' tokens and cost, and the Work tab's time and cost: read through the sessions module's ports.
    SessionsModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    TaskMapper,
    TaskResponseMapper,
    MilestoneMapper,
    MilestoneResponseMapper,
    PlanEventMapper,
    PlanStatsResponseMapper,
    WorkAnalyticsResponseMapper,
    TaskFilingResolver,
    WorkTaskLogResolver,
    { provide: TASK_REPOSITORY, useClass: TaskRepository },
    { provide: MILESTONE_REPOSITORY, useClass: MilestoneRepository },
    { provide: PLAN_EVENT_REPOSITORY, useClass: PlanEventRepository },
    { provide: TASK_SESSION_READER, useClass: TaskSessionRepository },
    { provide: WORK_ANALYTICS_READER, useClass: WorkAnalyticsRepository },
  ],
  // The task-session read only aggregates links, so Analytics can be handed it.
  exports: [TASK_SESSION_READER],
})
export class TasksModule {}
