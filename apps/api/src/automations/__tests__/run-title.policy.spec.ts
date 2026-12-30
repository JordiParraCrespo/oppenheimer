import { describe, expect, it } from 'vitest';
import type { RunReadModel } from '../domain/automation-read.types';
import { runTitleOf } from '../domain/runs/run-title.policy';
import { run } from './automation-rows.spec-support';

/**
 * What the lists and the run page call a run. What breaks it: a session that
 * was given a name losing it, or one that was not showing a placeholder.
 */

const named = (overrides: Partial<RunReadModel> = {}) =>
  run({
    cause: 'event',
    causeSummary: { label: 'Push', text: 'Fix it', eventType: 'push' },
    sessionName: 'Fix flaky test',
    sessionNamed: true,
    ...overrides,
  });

describe('what a run is called', () => {
  it('is its session’s given name, else the automation’s and what started it', () => {
    expect(runTitleOf(named())).toBe('Fix flaky test');
    expect(runTitleOf(named({ sessionNamed: false }))).toBe('Nightly audit · push');
    expect(runTitleOf(named({ sessionName: null }))).toBe('Nightly audit · push');
    expect(runTitleOf(named({ sessionNamed: false, cause: 'manual' }))).toBe(
      'Nightly audit · manual run',
    );
  });
});
