// The scores, and the eval from end to end with a stand-in for the API.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repositoryWithApi } from '../support/fake-api.mjs';
import { missedIn, runEval } from '../support/run-eval.mjs';
import { percentile, score, wer } from './score.mjs';

const FOLDER = 'scripts/evals/voice';

test('only the words that a person would have to fix are errors', () => {
  assert.equal(wer('Arregla `el` bucle.', 'arregla el bucle'), 0);
  assert.equal(wer('one two three four', 'one too three'), 0.5);
  assert.equal(wer('', ''), 0);
  assert.equal(wer('', 'a'), 1);
});

test('a text has to be as good as the one of Wispr Flow, or under 10 % without one', () => {
  const expected = 'a b c d e f g h i j';
  const oneWrong = { text: 'a b c d e f g h i x', raw: 'a' };
  const twoWrong = { text: 'a b c d e f g h x x', raw: 'a' };
  const isGoodEnough = (item, answer) => score({ expected, ...item }, answer).isGoodEnough;
  assert.equal(isGoodEnough({}, oneWrong), true);
  assert.equal(isGoodEnough({}, twoWrong), false);
  assert.equal(isGoodEnough({ wispr: expected }, oneWrong), false);
  assert.equal(isGoodEnough({ wispr: twoWrong.text }, twoWrong), true);
});

test('a percentile is one of the values', () => {
  const values = [30, 10, 20, 40];
  assert.deepEqual([percentile(values, 50), percentile(values, 90)], [30, 40]);
});

const CASES = [
  { id: 'one', clip: 'clips/one.wav', expected: 'Fix useDictation', names: ['useDictation'] },
  { id: 'two', clip: 'clips/two.wav', expected: 'Fix it', vocabulary: ['a', 'b'], wispr: 'Fix' },
].map((item) => ({ vocabulary: [], ...item }));

function voice(t, answer, token = 'a-token') {
  const repository = repositoryWithApi(t, FOLDER, answer);
  repository.write(`${FOLDER}/cases.json`, JSON.stringify(CASES));
  for (const { clip, id } of CASES) repository.write(`${FOLDER}/${clip}`, `sound of ${id}`);
  repository.commit();
  const asEval = { ...repository, env: { ...repository.env, VOICE_EVAL_TOKEN: token } };
  return { ...runEval(asEval, FOLDER), repository };
}

test('each clip is sent with its vocabulary, and the totals are of all of them', (t) => {
  const answer = `() => ({ text: 'Fix it', raw: 'it', provider: 'p', polished: true })`;
  const ran = voice(t, answer);
  assert.equal(ran.status, 1, ran.stderr);
  assert.deepEqual(
    ran.repository.said().map(({ sent }) => sent),
    [{ audio: 'sound of one' }, { audio: 'sound of two', vocabulary: 'a\nb' }],
  );
  const [one, two] = missedIn(ran);
  assert.deepEqual(Object.keys(one), ['few enough words to fix', 'spells useDictation']);
  assert.deepEqual(two, {});
  assert.match(
    ran.stdout,
    /\. WER 25\.0 % \(raw 75\.0 %, Wispr Flow 50\.0 %\), names right 0\.0 %, latency p50 \d+ ms, p90 \d+ ms$/m,
  );

  const graded = runEval(ran.repository, FOLDER, '--grade', ran.path);
  assert.equal(graded.status, 1, graded.stderr);
  assert.deepEqual(graded.report.results, ran.report.results);
});

test('a clip that was not answered is unsure, and so is an eval without a token or cases', (t) => {
  const answer = `({ sent }) => {
    if (sent.audio.endsWith('one')) throw new Error('down');
    return { text: 'Fix it', raw: '' };
  }`;
  const refused = voice(t, answer);
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /503 down/);
  assert.match(refused.stdout, /\. WER 0\.0 %/);
  const withoutToken = voice(t, '() => null', '');
  assert.equal(withoutToken.status, 2);
  assert.match(withoutToken.stderr, /Set VOICE_EVAL_TOKEN/);
  const empty = repositoryWithApi(t, FOLDER, '() => null');
  empty.commit();
  const withoutCases = runEval(empty, FOLDER);
  assert.equal(withoutCases.status, 2);
  assert.match(withoutCases.stderr, /copy cases\.example\.json/);
});
