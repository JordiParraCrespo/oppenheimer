/**
 * A bot eval grades what the model wrote. Where no model answered, there is only what the engine
 * says of its own failure, or nothing: both can pass, and a green eval lets the push through.
 * `bot-turn.ts` runs here in a small tree where all that it loads is a stand-in, without a build.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const AGENTS = 'packages/backend/agents';

const tree = mkdtempSync(join(tmpdir(), 'bot-turn-'));
after(() => rmSync(tree, { recursive: true, force: true }));

function write(path, text) {
  mkdirSync(dirname(join(tree, path)), { recursive: true });
  writeFileSync(join(tree, path), text);
}

const botTurn = readFileSync(join(ROOT, 'scripts/evals/bot-turn.ts'), 'utf8');
write('scripts/evals/bot-turn.ts', botTurn);
// Of the API, the hooks and the evals' SDK it only hands on what they answer.
for (const [, names, from] of botTurn.matchAll(
  /^(?:im|ex)port \{([^}]+)\} from '((?:\.\.|@oppenheimer)\/[^']+)'/gm,
)) {
  const path = from.startsWith('@') ? join('node_modules', from) : join('scripts/evals', from);
  write(
    path.endsWith('.mjs') ? path : `${path}.ts`,
    names.replace(/(\w+),?/g, 'export function $1() { return new Set(); }\n'),
  );
}

// Each engine says what `SAYS` holds, and all but our own loop may also throw.
write(
  `${AGENTS}/node_modules/@anthropic-ai/claude-agent-sdk/index.js`,
  `exports.query = async function* () {
    for (const message of JSON.parse(process.env.SAYS)) {
      if (message.throws) throw new Error(message.throws);
      yield message;
    }
  };`,
);
write(
  `${AGENTS}/dist/index.js`,
  'exports.createBotEngine = () => ({ run: () => JSON.parse(process.env.SAYS) });',
);
write(
  `${AGENTS}/node_modules/@anthropic-ai/sdk/index.js`,
  `const says = JSON.parse(process.env.SAYS);
  exports.default = class {
    messages = {
      create: async ({ max_tokens }) => {
        const message = says.shift();
        if (!max_tokens) throw new Error('max_tokens: Field required');
        if (message.throws) throw new Error(message.throws);
        return { ...message, usage: { input_tokens: 1, output_tokens: 1 } };
      },
    };
  };`,
);
write(
  `${AGENTS}/node_modules/@modelcontextprotocol/sdk/server/mcp.js`,
  'exports.McpServer = class { server = { setRequestHandler() {} }; };',
);
write(`${AGENTS}/node_modules/@modelcontextprotocol/sdk/types.js`, '');

write(
  'turn.ts',
  `import { actualTurn, transport } from './scripts/evals/bot-turn';
  const maxTokens = Number(process.env.MAX_TOKENS) || undefined;
  const grading = Boolean(process.env.GRADING);
  actualTurn(transport('a-model'), { system: '', message: '', tools: [], maxTurns: 2, maxTokens, grading })
    .then((turn) => console.log(JSON.stringify(turn)));`,
);

/** One turn on the engine that the variable chooses, which says this and nothing else. */
const turnOf = (says, variable = {}) =>
  spawnSync(join(ROOT, 'node_modules/.bin/tsx'), [join(tree, 'turn.ts')], {
    encoding: 'utf8',
    // What a turn leaves behind goes with the tree.
    env: { PATH: process.env.PATH, TMPDIR: tree, SAYS: JSON.stringify(says), ...variable },
  });

const MESSAGES_API = { ANTHROPIC_API_KEY: 'a-key' };
const OWN = { BOT_EVAL_ENGINE: 'own' };

const WHY = 'It says why.';
const HALF = 'Half an';
const text = (words) => [{ type: 'text', text: words }];
/** Claude Code tells of a refused call as if the model had written it, beside a code of the SDK. */
const refused = (error, content = text(WHY)) => ({
  type: 'assistant',
  error,
  message: { content },
});
const wrote = { type: 'assistant', message: { content: text(HALF) } };
const ended = (subtype, terminal_reason) => ({ type: 'result', subtype, terminal_reason });
const throws = { throws: WHY };
const failed = (failure) => ({ type: 'done', reason: 'failed', failure, error: WHY });
const wroteOnOwn = { type: 'text.done', text: HALF };
/** An answer of the Messages API. */
const said = (stop_reason, ...calls) => ({ stop_reason, content: [...text(HALF), ...calls] });
const call = { type: 'tool_use', id: 'a-call', name: 'react', input: {} };

// Regression: "You've hit your limit" passed for a short and friendly answer.
for (const [name, says, variable, why = WHY] of [
  ['a limit that is spent', [refused('rate_limit'), ended('success'), throws]],
  ['no credit left', [refused('billing_error'), ended('success'), throws]],
  ['a model that is not there', [refused('model_not_found'), ended('success'), throws]],
  ['a failure after which the SDK does not throw', [refused('rate_limit'), ended('success')]],
  ['a failure that has only a code', [refused(WHY, []), ended('success')]],
  ['Claude Code does not start', [throws]],
  ['Claude Code says in a result that it cannot start', [ended('error_during_execution'), throws]],
  ['Claude Code breaks off after an answer', [wrote, throws]],
  [
    'Claude Code says that it broke off after one',
    [wrote, ended('error_during_execution'), throws],
  ],
  ['Claude Code ends without a result', [wrote], {}, 'Claude Code gave no result.'],
  ['the Messages API is out of reach', [throws], MESSAGES_API],
  ['the Messages API breaks off after an answer', [said('tool_use', call), throws], MESSAGES_API],
  // Claude Code has the same code for a context that is full.
  ['a model that declines', [refused('invalid_request'), ended('success', 'api_error'), throws]],
  [
    'a model that declines, on the Messages API',
    [said('refusal')],
    MESSAGES_API,
    'The model declined to answer.',
  ],
  ['a limit that is spent, on our own loop', [failed('rate_limit')], OWN],
  ['a model that is not there, on our own loop', [failed('refused')], OWN],
  ['our own loop breaks off after an answer', [wroteOnOwn, failed('unavailable')], OWN],
]) {
  test(`stops the eval: ${name}`, () => {
    const { status, stdout, stderr } = turnOf(says, variable);
    assert.match(
      stderr,
      new RegExp(`^The eval stops here: no model answered. (Error: )?${why}$`, 'm'),
    );
    assert.equal(status, 2);
    assert.equal(stdout, '');
  });
}

const PAST_CONTEXT = '400 prompt is too long: 2 tokens > 1 maximum';

// What breaks this: a bot that does too much or too little in a turn ends the eval, and no case is graded.
for (const [name, stopped, ...turn] of [
  [
    'an answer that is cut off',
    `Error: ${WHY}`,
    [wrote, refused('max_output_tokens'), ended('success'), throws],
  ],
  // The SDK throws after such a result.
  ['a turn at its cap', `Error: ${WHY}`, [wrote, ended('error_max_turns'), throws]],
  ...['prompt_too_long', 'blocking_limit', 'rapid_refill_breaker'].map((reason) => [
    `a context that is full: ${reason}`,
    WHY,
    [wrote, refused('invalid_request'), ended('success', reason)],
  ]),
  [
    'an answer that is cut off, on the Messages API',
    'max_tokens',
    [said('max_tokens', call)],
    // The smallest cap of a bot's turn, in `bot-group-chat`.
    { ...MESSAGES_API, MAX_TOKENS: '1024' },
  ],
  [
    'an answer that fills the context, on the Messages API',
    'model_context_window_exceeded',
    [said('model_context_window_exceeded')],
    MESSAGES_API,
  ],
  [
    'a prompt that is past the context, on the Messages API',
    'prompt_too_long',
    [said('tool_use', call), { throws: PAST_CONTEXT }],
    MESSAGES_API,
  ],
  [
    'a turn at its cap, on our own loop',
    'max_turns',
    [wroteOnOwn, { type: 'done', reason: 'max_steps' }],
    OWN,
  ],
  ['a context that is full, on our own loop', WHY, [wroteOnOwn, failed('context')], OWN],
  ['an answer that is cut off, on our own loop', WHY, [wroteOnOwn, failed('other')], OWN],
]) {
  test(`leaves it to be graded: ${name}`, () => {
    const { status, stdout, stderr } = turnOf(...turn);
    assert.equal(status, 0, stderr);
    const seen = JSON.parse(stdout);
    assert.equal(seen.stopped, stopped);
    assert.equal(seen.answer, HALF, 'only what the bot wrote is its answer');
  });
}

// What breaks this: a grader that says "yes, because" ends the eval, and so does a bot that rightly says nothing.
for (const [name, answer, ...turn] of [
  [
    'a verdict that a cap of a few tokens cuts off',
    HALF,
    [said('max_tokens')],
    // The largest cap that keeps an answer short, in `bot-suggestion`.
    { ...MESSAGES_API, MAX_TOKENS: '200' },
  ],
  ['a bot that says nothing', '', [ended('success')]],
]) {
  test(`takes it for a whole turn: ${name}`, () => {
    const { status, stdout, stderr } = turnOf(...turn);
    assert.equal(status, 0, stderr);
    const seen = JSON.parse(stdout);
    assert.equal(seen.stopped, undefined);
    assert.equal(seen.answer, answer);
  });
}

// Regression: half a verdict was read as one that finds nothing wrong, and the case passed.
test('leaves the run unsure where the verdict of a judge is cut off', () => {
  const { status, stdout, stderr } = turnOf([said('max_tokens')], {
    ...MESSAGES_API,
    GRADING: 'true',
  });
  assert.match(stderr, /no verdict: max_tokens/);
  assert.notEqual(status, 0);
  assert.equal(stdout, '');
});
