#!/usr/bin/env node
// How good is dictation, on real voices, against Wispr Flow?
//
// Each case in `cases.json` is one recorded clip (a 16-bit PCM WAV under
// `clips/`), what its speaker meant to type (`expected`), the names the
// screen would have shown (`vocabulary`), the ones that must come out
// spelled right (`names`), and optionally what Wispr Flow wrote for the same
// clip (`wispr`). The runner sends every clip through the real pipeline,
// `POST /v1/voice/transcriptions` on a running API, exactly as the console
// does, and scores:
//   wer      word error rate of the answer against `expected`, after both are
//            lowercased and stripped of punctuation and backticks: what the
//            person would have had to fix. Also for the raw transcript (the
//            speech model alone) and for Wispr Flow's text, when given.
//   names    the share of `names` that appear in the answer exactly as written
//   latency  the request's time, stop to text, as the console waits for it
// A case passes when its answer's WER is no worse than Wispr Flow's (or at
// most 10 % where there is no Wispr text) and every name is right.
//
// The ways to run it are in `../support/api-eval.mjs`, and its settings:
//   VOICE_EVAL_API     default http://localhost:3000/api
//   VOICE_EVAL_TOKEN   an API token with sessions:write
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '@oppenheimer/evals-sdk';
import { ApiEval } from '../support/api-eval.mjs';
import { meanPercent, percentile, score } from './score.mjs';

class Voice extends ApiEval {
  loadCases() {
    if (!existsSync(join(this.dir, 'cases.json')))
      throw new Error('No cases.json: copy cases.example.json and record its clips (README.md).');
    this.cases = super.loadCases();
    return this.cases;
  }

  async turn({ clip, vocabulary = [] }) {
    const body = new FormData();
    const audio = readFileSync(join(this.dir, clip));
    body.append('audio', new Blob([audio], { type: 'audio/wav' }), 'dictation.wav');
    if (vocabulary.length > 0) body.append('vocabulary', vocabulary.join('\n'));
    const started = performance.now();
    const answer = await this.request('POST', '/voice/transcriptions', { body });
    const latencyMs = Math.round(performance.now() - started);
    const { text, raw, provider, polished } = answer;
    return { text, raw, provider, polished, latencyMs };
  }

  checks(turn, item) {
    const { wer, bar, isGoodEnough, names, wrongNames } = score(item, turn);
    const rate = `${meanPercent([wer])}, over ${meanPercent([bar])}: ${turn.text}`;
    return [
      check('few enough words to fix', isGoodEnough, rate),
      ...names.map((name) => check(`spells ${name}`, !wrongNames.includes(name), turn.text)),
    ];
  }

  summary(runs) {
    const answered = runs.filter(({ turn }) => turn);
    if (answered.length === 0) return '';
    const scores = answered.map(({ caseId, turn }) =>
      score(
        this.cases.find(({ id }) => id === caseId),
        turn,
      ),
    );
    const mean = (field) => meanPercent(scores.map((each) => each[field]));
    const names = scores.map((each) =>
      each.names.length > 0 ? 1 - each.wrongNames.length / each.names.length : null,
    );
    const latencies = answered.map(({ turn }) => turn.latencyMs);
    return [
      `WER ${mean('wer')} (raw ${mean('rawWer')}, Wispr Flow ${mean('wisprWer')})`,
      `names right ${meanPercent(names)}`,
      `latency p50 ${percentile(latencies, 50)} ms, p90 ${percentile(latencies, 90)} ms`,
    ].join(', ');
  }

  show({ latencyMs, text }) {
    return `${latencyMs} ms: ${text}`;
  }
}

await new Voice(import.meta.dirname, 'VOICE_EVAL').start();
