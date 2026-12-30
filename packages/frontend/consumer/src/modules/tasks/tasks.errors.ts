import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

/** Client-side fallbacks, used only when the API answered with no problem document. */
export const TasksErrors = {
  FETCH_LIST_FAILED: { code: 'TASKS_CLIENT_001', message: 'Failed to load the board' },
  SAVE_FAILED: { code: 'TASKS_CLIENT_002', message: 'Failed to save the task' },
  MOVE_FAILED: { code: 'TASKS_CLIENT_003', message: 'Failed to move the task' },
  DELETE_FAILED: { code: 'TASKS_CLIENT_004', message: 'Failed to delete the task' },
  START_SESSION_FAILED: { code: 'TASKS_CLIENT_005', message: 'Failed to start the session' },
  LINK_FAILED: { code: 'TASKS_CLIENT_006', message: 'Failed to link the session' },
  FETCH_MILESTONES_FAILED: { code: 'TASKS_CLIENT_007', message: 'Failed to load the milestones' },
  SAVE_MILESTONE_FAILED: { code: 'TASKS_CLIENT_008', message: 'Failed to save the milestone' },
  DELETE_MILESTONE_FAILED: { code: 'TASKS_CLIENT_009', message: 'Failed to delete the milestone' },
  FETCH_STATS_FAILED: { code: 'TASKS_CLIENT_010', message: 'Failed to load the statistics' },
  FETCH_WORK_FAILED: { code: 'TASKS_CLIENT_011', message: 'Failed to load the work analytics' },
  FETCH_TASK_FAILED: { code: 'TASKS_CLIENT_012', message: 'Failed to load the task' },
  LIST_STOPPED_SHORT: { code: 'TASKS_CLIENT_013', message: 'Not every task could be loaded' },
  MILESTONES_STOPPED_SHORT: {
    code: 'TASKS_CLIENT_014',
    message: 'Not every milestone could be loaded',
  },
  FETCH_MILESTONE_FAILED: { code: 'TASKS_CLIENT_015', message: 'Failed to load the milestone' },
} as const satisfies Record<string, ErrorDefinition>;
