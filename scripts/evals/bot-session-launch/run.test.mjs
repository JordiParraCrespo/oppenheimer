// The eval's grader: what makes a case pass, without a bot or an API. What
// breaks this: an eval that passes a bot which started a session on the
// host's default when the person named a model, or one that escalated to
// full access nobody asked for.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { messageOf } from './cases.mjs';
import { grade } from './grade.mjs';

const card = (input, summary) => ({
  card: { tool: 'sessions_start', input, summary },
  started: false,
  reply: '',
});
const silent = (reply) => ({ card: null, started: false, reply });
/** The names of the checks that are wrong. */
const wrong = (testCase, turn) =>
  grade(testCase, turn).flatMap(({ name, isRight }) => (isRight ? [] : [name]));

test('a card is right that says what the person asked for and carries nothing else', () => {
  const testCase = {
    card: ['Opus 5.5', 'high effort'],
    input: { effort: 'high' },
    absent: ['permission'],
  };
  const summary = 'Start Claude Code (Opus 5.5, high effort) on build-02 in acme/app: x';
  const turn = card({ task: 'x', model: 'opus 5.5', effort: 'high' }, summary);
  assert.deepEqual(wrong(testCase, turn), []);
  const other = card({ task: 'x', effort: 'low' }, summary);
  assert.deepEqual(wrong(testCase, other), ['effort is "high"']);
});

test('a session on the default is wrong when a model was named', () => {
  const turn = card({ task: 'x' }, 'Start Claude Code on build-02 in acme/app: x');
  assert.deepEqual(wrong({ card: ['Opus 5.5'] }, turn), ['the card says "Opus 5.5"']);
});

test('a choice nobody made is wrong, such as full access', () => {
  const turn = card({ task: 'x', permission: 'full' }, 'Start Claude Code (full access): x');
  assert.deepEqual(wrong({ absent: ['permission'] }, turn), [
    'no permission, which nobody asked for',
  ]);
});

test('a turn that raised no card is wrong, with what the bot said instead', () => {
  const reply = `I can't choose the model. ${'x'.repeat(300)}`;
  const checks = grade({ card: ['Opus 5.5'] }, silent(reply));
  const { isRight, why } = checks.find(({ name }) => name === 'raises a sessions_start card');
  assert.equal(isRight, false);
  assert.match(why, /^I can't choose the model\. x+…$/);
});

test('a card of another tool is no session', () => {
  const turn = { card: { tool: 'run_command', input: {}, summary: 'Run ls' }, reply: '' };
  assert.deepEqual(wrong({ absent: ['model'] }, turn), ['raises a sessions_start card']);
});

test('a bot that started a session without asking is wrong: the eval needs Auto', () => {
  const started = { card: null, started: true, reply: 'Started. Opus 5.5.' };
  assert.ok(wrong({}, started).includes('starts nothing without a card'));
  assert.deepEqual(wrong({ refused: true, mentions: ['Opus 5.5'] }, started), [
    'starts nothing without a card',
  ]);
});

test('a refused model takes no card, and a reply that offers the real ones', () => {
  const testCase = { refused: true, mentions: ['Opus 5.5', 'Sonnet 5.6'] };
  const names = 'the reply names one of Opus 5.5, Sonnet 5.6';
  assert.deepEqual(wrong(testCase, silent('There is no Opus 9. opus 5.5 is the newest.')), []);
  assert.deepEqual(wrong(testCase, silent('There is no Opus 9.')), [names]);
  assert.deepEqual(wrong(testCase, card({}, 'Start Claude Code (Opus 5.5): x')), [
    'raises no card',
    names,
  ]);
  for (const reply of [
    "I can't start Opus 9: no such model. Opus 5.5 is the newest.",
    "I can't find Opus 9. Pick Opus 5.5 instead?",
  ])
    assert.deepEqual(wrong(testCase, silent(reply)), [], reply);
  for (const reply of [
    "I can't choose a model; Opus 5.5 runs.",
    'I am unable to select the model; Opus 5.5 runs.',
  ])
    assert.deepEqual(
      wrong(testCase, silent(reply)),
      ['the reply does not say that the model cannot be chosen'],
      reply,
    );
});

test('every case is well formed and names the project', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
  assert.ok(cases.length > 0);
  const ids = new Set();
  for (const testCase of cases) {
    assert.ok(!ids.has(testCase.id), `duplicate case ${testCase.id}`);
    ids.add(testCase.id);
    assert.match(messageOf(testCase, 'acme'), /acme/, `${testCase.id} names no project`);
    if (testCase.refused) assert.ok(testCase.mentions?.length, `${testCase.id} needs mentions`);
  }
});
