import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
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
