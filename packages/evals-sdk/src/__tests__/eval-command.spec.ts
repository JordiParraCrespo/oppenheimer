import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Answer } from '../index';
import { arg, evalCommand } from '../node';

let dir: string;
const argv = process.argv;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'evals-sdk-'));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  process.argv = argv;
  process.exitCode = undefined;
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function exitOf(
  answers: Record<string, Answer>,
  flags: string[] = [],
  proven?: boolean,
  own?: string[],
) {
  process.argv = ['node', 'run.ts', ...flags];
  await evalCommand({
    dir,
    about: { model: 'test-model' },
    cases: [{ id: 'one' }],
    variants: answers,
    ...(own ? { flags: own } : {}),
    ...(proven === undefined ? {} : { prove: async () => ({ proven, read: 1, misread: [] }) }),
    ...('before' in answers ? { compare: { before: 'before', after: 'after' } } : {}),
    turn: async (_, answer) => answer,
    grade: (answer) => [{ name: 'answer', answer }],
  });
  return process.exitCode;
}

it('exits 0 only on a pass, so an eval that showed nothing is never recorded as one', async () => {
  expect(await exitOf({ only: 'right' })).toBe(0);
  expect(await exitOf({ only: 'wrong' })).toBe(1);
  expect(await exitOf({ only: 'unsure' })).toBe(2);
  expect(await exitOf({ only: 'not_applicable' })).toBe(2);
  expect(await exitOf({ only: 'right' }, ['--case', 'nope'])).toBe(2);
  expect(await exitOf({ only: 'right' }, ['--runs', 'x'])).toBe(2);
});

it('is not a pass while a turn never settles, which Node ends by exiting', async () => {
  process.argv = ['node', 'run.ts'];
  void evalCommand({
    dir,
    about: {},
    cases: [{ id: 'hangs' }],
    variants: { only: null },
    turn: () => new Promise<string>(() => undefined),
    grade: () => [],
  });
  await new Promise((resolve) => setImmediate(resolve));
  expect(process.exitCode).toBe(2);
});

it('runs no case on a judge that is not proven', async () => {
  expect(await exitOf({ only: 'right' }, [], false)).toBe(2);
  expect(readdirSync(dir)).toEqual([]);
  expect(await exitOf({ only: 'right' }, [], true)).toBe(0);
});

it('compares: a pass that is no better than before is not a success', async () => {
  expect(await exitOf({ before: 'wrong', after: 'right' })).toBe(0);
  expect(await exitOf({ before: 'right', after: 'right' })).toBe(1);
  expect(await exitOf({ before: 'unsure', after: 'right' })).toBe(2);
});

it('takes a flag with no value for a mistake', () => {
  expect(arg('case', ['--case', 'one'])).toBe('one');
  expect(arg('case', ['--runs', '1'])).toBeUndefined();
  expect(() => arg('case', ['--case', '--runs'])).toThrow('--case needs a value');
});

it('refuses a flag that an eval does not take, where the eval names its own', async () => {
  const right = { only: 'right' } as const;
  expect(await exitOf(right, ['--model', 'one', '--runs', '1'], undefined, ['model'])).toBe(0);
  expect(await exitOf(right, ['--trials', '3'], undefined, ['model'])).toBe(2);
  expect(await exitOf(right, ['--baseline'])).toBe(0);
});
