import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { MilestoneRepositoryPort } from '../database/milestone.repository.port';
import type { PlanEventRepositoryPort } from '../database/plan-event.repository.port';
import type { TaskRepositoryPort } from '../database/task.repository.port';

/**
 * The tasks module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type TaskRepositoryFake = PortFake<TaskRepositoryPort>;

export function taskRepositoryFake(answers: Partial<TaskRepositoryPort> = {}): TaskRepositoryFake {
  const fake = fakeOf<TaskRepositoryPort>('TaskRepositoryPort');
  return fake.track({
    findSummaryTasks: vi.fn(answers.findSummaryTasks ?? fake.unexpected('findSummaryTasks')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findBreakdown: vi.fn(answers.findBreakdown ?? fake.unexpected('findBreakdown')),
    findColumnPage: vi.fn(answers.findColumnPage ?? fake.unexpected('findColumnPage')),
    findCounts: vi.fn(answers.findCounts ?? fake.unexpected('findCounts')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveFields: vi.fn(answers.saveFields ?? fake.unexpected('saveFields')),
    saveTriage: vi.fn(answers.saveTriage ?? fake.unexpected('saveTriage')),
    move: vi.fn(answers.move ?? fake.unexpected('move')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    attach: vi.fn(answers.attach ?? fake.unexpected('attach')),
    detach: vi.fn(answers.detach ?? fake.unexpected('detach')),
  });
}

export type MilestoneRepositoryFake = PortFake<MilestoneRepositoryPort>;

export function milestoneRepositoryFake(
  answers: Partial<MilestoneRepositoryPort> = {},
): MilestoneRepositoryFake {
  const fake = fakeOf<MilestoneRepositoryPort>('MilestoneRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    progressOf: vi.fn(answers.progressOf ?? fake.unexpected('progressOf')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type PlanEventRepositoryFake = PortFake<PlanEventRepositoryPort>;

export function planEventRepositoryFake(
  answers: Partial<PlanEventRepositoryPort> = {},
): PlanEventRepositoryFake {
  const fake = fakeOf<PlanEventRepositoryPort>('PlanEventRepositoryPort');
  return fake.track({
    weeklyTaskCounts: vi.fn(answers.weeklyTaskCounts ?? fake.unexpected('weeklyTaskCounts')),
  });
}
