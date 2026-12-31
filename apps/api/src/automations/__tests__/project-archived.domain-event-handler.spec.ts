import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { OrganizationId, ProjectId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { projectLookupFake } from '../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../projects/domain/project.entity';
import { ProjectArchivedPausesAutomationsDomainEventHandler } from '../application/event-handlers/project-archived.domain-event-handler';
import type { AutomationEntity } from '../domain/automation.entity';
import { sessionAutomation } from './automation-rows.spec-support';
import { automationRepositoryFake } from './automations-ports.spec-support';

const NOW = new Date('2026-12-30T10:00:00Z');

/**
 * Retiring a project pauses its automations. The event is delivered at least once and
 * can be minutes late, and a project can be restored: what breaks this is a late
 * delivery pausing again what the owner restored and resumed. Synthetic data.
 */
const EVENT = {
  aggregateId: testId<ProjectId>('project-1'),
  organizationId: testId<OrganizationId>('org-1'),
};

function setup(
  found: AutomationEntity[],
  { restored = false, refuses }: { restored?: boolean; refuses?: string } = {},
) {
  const project = ProjectEntity.createNew({
    organizationId: testId('org-1'),
    name: 'Apollo',
    slug: 'apollo',
    repositories: [],
  });
  const automations = automationRepositoryFake({
    findLiveInProjectForSystem: async () => found,
    saveForSystem: async ({ id }) => {
      if (id === refuses) throw new Error('changed underneath');
    },
  });
  const projects = projectLookupFake({
    findOneById: async () => (restored ? Some(project) : None),
  });
  return {
    handler: new ProjectArchivedPausesAutomationsDomainEventHandler(
      automations,
      projects,
      new FakeClock(Time.fromDate(NOW)),
    ),
    automations,
    projects,
  };
}

describe('ProjectArchivedPausesAutomationsDomainEventHandler', () => {
  it('pauses the automations of a retired project, once however often it is delivered', async () => {
    const nightly = sessionAutomation();
    const { handler, automations, projects } = setup([nightly]);

    await handler.handle(EVENT);
    await handler.handle(EVENT);

    expect(nightly).toMatchObject({ pausedReason: 'project_archived', pausedAt: NOW });
    expect(automations.saveForSystem).toHaveBeenCalledTimes(1);
    expect(projects.findOneById).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', bypass: false }),
      'project-1',
    );
  });

  it('leaves alone what the owner resumed after restoring the project', async () => {
    const resumed = sessionAutomation();
    const { handler, automations } = setup([resumed], { restored: true });

    await handler.handle(EVENT);

    expect(resumed.isPaused).toBe(false);
    expect(automations.saveForSystem).not.toHaveBeenCalled();
  });

  it('pauses the rest when one cannot be saved, and fails so the event is delivered again', async () => {
    const { handler, automations } = setup(
      [sessionAutomation({}, testId('a1')), sessionAutomation({}, testId('a2'))],
      { refuses: 'a1' },
    );

    await expect(handler.handle(EVENT)).rejects.toThrow('changed underneath');
    expect(automations.saveForSystem.mock.calls.map(([{ id }]) => id)).toEqual(['a1', 'a2']);
  });
});
