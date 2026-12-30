import { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { automationEntity as baseAutomationEntity } from '@oppenheimer/frontend-consumer/testing';

const AT = new Date('2026-09-26T09:00:00Z');

/** A real automation, named by its id and run every day at nine on a host. */
export function automationEntity({
  id = 'automation-1',
  nextRunAt = null,
}: {
  id?: string;
  nextRunAt?: Date | null;
} = {}): AutomationEntity {
  return baseAutomationEntity({
    id,
    projectId: 'project-1',
    name: id,
    nextRunAt,
    revision: {
      id: `${id}-r1`,
      number: 1,
      place: 'host',
      hostId: 'host-1',
      agent: 'claude-code',
      model: null,
      permission: 'auto',
      effort: null,
      prompt: 'Audit.',
      repositories: [],
      createdAt: AT,
    },
    triggers: [
      {
        source: 'schedule',
        id: `${id}-t1`,
        frequency: 'daily',
        hour: 9,
        minute: 0,
        timezone: 'UTC',
        nextFireAt: nextRunAt,
      },
    ],
    createdAt: AT,
    updatedAt: AT,
  });
}
