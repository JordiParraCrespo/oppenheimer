import { describe, expect, it } from 'vitest';
import { automationStatusOf } from '../domain/automation-status.policy';

describe('automationStatusOf', () => {
  it.each([
    ['running', { isPaused: true }, { running: true }],
    ['running', { isPaused: false }, { running: true }],
    ['paused', { isPaused: true }, { running: false }],
    ['paused', { isPaused: true }, undefined],
    ['active', { isPaused: false }, { running: false }],
    ['active', { isPaused: false }, undefined],
  ] as const)('says %s for %o with %o', (status, automation, digest) => {
    expect(automationStatusOf(automation, digest)).toBe(status);
  });
});
