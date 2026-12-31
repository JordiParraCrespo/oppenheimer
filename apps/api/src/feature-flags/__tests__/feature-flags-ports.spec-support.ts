import type { FeatureFlagKey, FeatureFlagValueOf } from '@oppenheimer/shared/feature-flags';
import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { FlagEvaluatorPort, FlagSnapshotPort } from '../application/flag-evaluator.port';
import type { FeatureFlagRepositoryPort } from '../database/feature-flag.repository.port';
import type { FlagChangeRepositoryPort } from '../database/flag-change.repository.port';
import { type FlagSegmentRepositoryPort } from '../database/flag-segment.repository.port';

export type FlagEvaluatorFake = PortFake<FlagEvaluatorPort, 'valueOf'>;

/** The flags a test turns on or picks an arm of. */
export type FlagValues = { [K in FeatureFlagKey]?: FeatureFlagValueOf<K> };

/**
 * A fresh `FlagEvaluatorPort` that reads the flags given here through
 * `valueOf`. A flag it was not given, and any method a spec gives no answer
 * for, throws.
 */
export function flagEvaluatorFake(
  answers: Partial<Omit<FlagEvaluatorPort, 'valueOf'>> = {},
  values: FlagValues = {},
): FlagEvaluatorFake {
  const fake = fakeOf<FlagEvaluatorPort>('FlagEvaluatorPort');
  return fake.track({
    evaluate: vi.fn(answers.evaluate ?? fake.unexpected('evaluate')),
    isEnabled: vi.fn(answers.isEnabled ?? fake.unexpected('isEnabled')),
    evaluateClientFlags: vi.fn(
      answers.evaluateClientFlags ?? fake.unexpected('evaluateClientFlags'),
    ),
    valueOf: <K extends FeatureFlagKey>(key: K): FeatureFlagValueOf<K> =>
      values[key] ?? fake.unexpected('valueOf')(),
  });
}

export type FeatureFlagRepositoryFake = PortFake<FeatureFlagRepositoryPort, 'serialized'>;

export function featureFlagRepositoryFake(
  answers: Partial<FeatureFlagRepositoryPort> = {},
): FeatureFlagRepositoryFake {
  const fake = fakeOf<FeatureFlagRepositoryPort>('FeatureFlagRepositoryPort');
  return fake.track({
    findOneByKey: vi.fn(answers.findOneByKey ?? fake.unexpected('findOneByKey')),
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    fingerprint: vi.fn(answers.fingerprint ?? fake.unexpected('fingerprint')),
    serialized: answers.serialized ?? fake.unexpected('serialized'),
  });
}

export type FlagSegmentRepositoryFake = PortFake<FlagSegmentRepositoryPort>;

export function flagSegmentRepositoryFake(
  answers: Partial<FlagSegmentRepositoryPort> = {},
): FlagSegmentRepositoryFake {
  const fake = fakeOf<FlagSegmentRepositoryPort>('FlagSegmentRepositoryPort');
  return fake.track({
    findOneByKey: vi.fn(answers.findOneByKey ?? fake.unexpected('findOneByKey')),
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    fingerprint: vi.fn(answers.fingerprint ?? fake.unexpected('fingerprint')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
  });
}

export function flagChangeRepositoryFake(
  answers: Partial<FlagChangeRepositoryPort> = {},
): PortFake<FlagChangeRepositoryPort> {
  const fake = fakeOf<FlagChangeRepositoryPort>('FlagChangeRepositoryPort');
  return fake.track({
    record: vi.fn(answers.record ?? fake.unexpected('record')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
  });
}

export function flagSnapshotFake(
  answers: Partial<FlagSnapshotPort> = {},
): PortFake<FlagSnapshotPort> {
  const fake = fakeOf<FlagSnapshotPort>('FlagSnapshotPort');
  return fake.track({ reload: vi.fn(answers.reload ?? fake.unexpected('reload')) });
}
