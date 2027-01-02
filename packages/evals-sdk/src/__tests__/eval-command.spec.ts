import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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
  own?: Record<string, 'string' | 'boolean'>,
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
  expect(arg('case', ['--cases=two', '--case=one=1'])).toBe('one=1');
  expect(arg('case', ['--runs', '1'])).toBeUndefined();
  expect(() => arg('case', ['--case', '--runs'])).toThrow('--case needs a value');
});

it('refuses what an eval does not take, where the eval names its own flags', async () => {
  const exitWith = (...argv: string[]) =>
    exitOf({ only: 'right' }, argv, undefined, { model: 'string', keep: 'boolean' });
  expect(await exitWith('--case', 'one', '--runs', '1', '--model', 'a', '--keep')).toBe(0);
  expect(await exitWith('--trials', '3')).toBe(2);
  expect(await exitWith('one')).toBe(2);
  expect(await exitWith('--keep', 'one')).toBe(2);
  expect(await exitWith('--keep=one')).toBe(2);
  expect(await exitOf({ only: 'right' }, ['--baseline'])).toBe(0);
});

it('takes the name of a case that the eval calls otherwise', async () => {
  process.argv = ['node', 'run.ts', '--case', 'uno'];
  const ran: string[] = [];
  await evalCommand({
    dir,
    about: {},
    cases: [
      { id: 'one', name: 'uno' },
      { id: 'two', name: 'dos' },
    ],
    isCalled: (item, name) => item.name === name,
    runs: 1,
    variants: { only: null },
    turn: async ({ id }) => ran.push(id),
    grade: () => [{ name: 'ran', answer: 'right' }],
  });
  expect(ran).toEqual(['one']);
});

it('has each run in the report before the next one ends, so one that is stopped leaves them', async () => {
  process.argv = ['node', 'run.ts'];
  const reportNow = () => {
    const files = readdirSync(join(dir, 'reports'));
    expect(files).toHaveLength(1);
    return JSON.parse(readFileSync(join(dir, 'reports', files[0] as string), 'utf8'));
  };
  await evalCommand({
    dir,
    about: { model: 'test-model' },
    cases: [{ id: 'one' }, { id: 'two' }],
    variants: { only: null },
    runs: 1,
    parallel: 1,
    turn: async ({ id }) => {
      if (id === 'two')
        expect(reportNow()).toMatchObject({
          model: 'test-model',
          verdict: 'unfinished',
          results: [{ caseId: 'one', turn: 'did one' }],
        });
      return `did ${id}`;
    },
    grade: () => [{ name: 'answer', answer: 'right' }],
  });
  expect(process.exitCode).toBe(0);
  expect(reportNow()).toMatchObject({
    verdict: 'pass',
    runs: 1,
    results: [{}, { turn: 'did two' }],
  });
});

it('ends with the summary of every run, or of the variant it judges', async () => {
  const lastLine = async (compared: boolean) => {
    const printed = vi.spyOn(console, 'log').mockClear();
    process.argv = ['node', 'run.ts', '--runs', '2'];
    await evalCommand({
      dir,
      about: { model: 'test-model' },
      cases: [{ id: 'one' }, { id: 'two' }],
      variants: { before: 'wrong', after: 'right' },
      ...(compared ? { compare: { before: 'before', after: 'after' } as const } : {}),
      turn: async (_, answer: Answer) => answer,
      grade: (answer) => [{ name: 'answer', answer }],
      summary: (runs) => runs.map(({ variant }) => variant).join(' '),
    });
    return printed.mock.calls.flat().find((line) => String(line).startsWith('\ntest-model'));
  };
  expect(await lastLine(true)).toMatch(/\. after after after after$/);
  expect((await lastLine(false))?.match(/before|after/g)).toHaveLength(8);
});
