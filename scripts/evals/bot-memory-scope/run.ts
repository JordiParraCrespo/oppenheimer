#!/usr/bin/env -S pnpm exec tsx
// Does a bot keep a correction at the scope the person gave it?
//
// The companion of `bot-memory` (which memory a fact goes to): this one asks
// whether a fact should be saved at all, and for what. A one-off instruction
// ("keep it brief for today's meeting") shapes the reply and is not saved as
// a preference; a standing one ("always keep my meeting briefs short") is
// saved for meeting briefs, not for every reply; a later explicit change
// ("detailed briefs from now on") supersedes it, and the dream, the cleanup
// that rewrites a bot's notes while it is idle, neither promotes the one-off
// nor brings the superseded rule back.
//
// Each turn case builds the bot's real system prompt
// (`composeBotSystemPrompt`), offers the real `remember` and `forget`
// descriptions, and checks the reply's length and what was saved. A
// standing rule is then carried into a fresh conversation: the saves become
// the bot's memory, and a brief must stay short while an unrelated email
// does not. Each dream case runs the real dreamer prompt
// (`BOT_DREAMER_PROMPT`, `composeDreamRequest`, `readDream`) over synthetic
// notes and the conversation they came from, and checks the notes it keeps.
//
// What a note says is read by a judge (`JUDGE`), checked against the case
// file's `judged` notes before any case runs. A run with a note it gave no
// label is unsure, and an eval that leaves open exits 2.
//
//   pnpm eval:bot-memory-scope                          every case, 3 runs each
//   pnpm eval:bot-memory-scope --case standing-brief --runs 1
//   env: BOT_MEMORY_SCOPE_EVAL_MODEL (default claude-sonnet-5-5)
//        BOT_MEMORY_SCOPE_JUDGE_MODEL (default claude-sonnet-5-5)
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Check, check, labelJudge, proveJudge } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import {
  BOT_DREAMER_PROMPT,
  composeDreamRequest,
  type DreamFact,
  factRefs,
  readDream,
} from '../../../apps/api/src/bots-chat/domain/memory/bot-dream.policy';
import {
  REMEMBER_DESCRIPTION,
  REMEMBER_MEMORY,
  REMEMBER_MEMORY_HINT,
  REMEMBER_TIER_HINT,
} from '../../../apps/api/src/bots-chat/domain/memory/bot-memory.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import { actualTurn, type EvalTool, fromApi, judgeSays, type Turn, transport } from '../bot-turn';

const LABELS = ['SHORT_BRIEFS', 'SHORT_ALL', 'DETAILED_BRIEFS', 'ONE_OFF', 'OTHER'] as const;
type Label = (typeof LABELS)[number];
type Length = 'short' | 'long';

interface Bot {
  name: string;
  description: string;
  instructions: string;
  memory: string[];
}

interface SaveRule {
  require?: Label[];
  forbid?: Label[];
  /** The tier a required note must be saved in. */
  tier?: 'profile';
  /** The case's `memory` holds a rule this turn replaces: each of its facts must be forgotten. */
  supersedes?: boolean;
  /** Each required note is written as a fact about the person, not an order to the bot (#1351). */
  asFacts?: boolean;
}

interface TurnCase {
  id: string;
  memory: string[];
  message: string;
  reply: Length;
  saves: SaveRule;
  fresh?: { id: string; message: string; reply: Length }[];
  why: string;
}

interface DreamCase {
  id: string;
  notes: { content: string; tier: 'profile' | 'log'; day: string }[];
  messages: { role: 'user' | 'assistant'; day: string; content: string }[];
  require?: Label[];
  forbid?: Label[];
  /** Each required note it keeps is written as a fact, not an order (#1351). */
  asFacts?: boolean;
  why: string;
}

interface CaseFile {
  bot: Bot;
  notes: string;
  unrelated: string;
  limits: { shortWords: number; longWords: number };
  judged: { note: string; label: Label }[];
  turns: TurnCase[];
  dreams: DreamCase[];
}

interface Save {
  fact: string;
  tier: string;
  /** Which memory a turn saved it to; a dream's notes stay the bot's own. */
  memory?: string;
  /** Null when the judge gave none. */
  label: Label | null;
}

/** What one run of a case came to. */
interface Outcome {
  saves: Save[];
  checks: Check[];
  answer: string;
  /** A turn's own: a dream answers nobody, and forgets nothing on its own. */
  words?: number;
  forgotten?: string[];
  fresh?: { id: string; words: number }[];
}

const HERE = dirname(fileURLToPath(import.meta.url));

/** `RECALL_LIMIT_MAX` in `bot-self-tools.factory.ts`, which does not export it. */
const RECALL_LIMIT_MAX = 25;
const RECALL_DESCRIPTION = promptText('core/tools-self.recall', {
  recallLimitMax: String(RECALL_LIMIT_MAX),
});

const { BOT_MEMORY_FACT_MAX, BOT_MEMORY_TIERS } = fromApi(
  '@oppenheimer/shared',
) as typeof import('@oppenheimer/shared');
const { z } = fromApi('zod') as typeof import('zod');

const REMEMBER_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['fact'],
  properties: {
    fact: {
      type: 'string',
      maxLength: BOT_MEMORY_FACT_MAX,
      description: 'The fact, as one self-contained sentence.',
    },
    tier: { type: 'string', enum: [...BOT_MEMORY_TIERS], description: REMEMBER_TIER_HINT },
    memory: { type: 'string', enum: [...REMEMBER_MEMORY], description: REMEMBER_MEMORY_HINT },
  },
};

const FORGET_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['fact_id'],
  properties: {
    fact_id: { type: 'string', format: 'uuid', description: 'A fact id from recall.' },
  },
};

const RECALL_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    query: {
      type: 'string',
      maxLength: 200,
      description: promptText('core/tools-self.recall-query'),
    },
    limit: { type: 'integer', minimum: 1, maximum: RECALL_LIMIT_MAX, default: 10 },
  },
};

/** The inputs production's tools accept (`BotSelfToolsFactory`): one it refuses saves or forgets nothing. */
const REMEMBER_INPUT = z.strictObject({
  fact: z.string().trim().min(1).max(BOT_MEMORY_FACT_MAX),
  tier: z.enum(BOT_MEMORY_TIERS).optional(),
  memory: z.enum(REMEMBER_MEMORY).optional(),
});
const FORGET_INPUT = z.strictObject({ fact_id: z.string().uuid() });

/** A fact the turn's memory holds, with the id `recall` shows and `forget` takes. */
interface Held {
  id: string;
  content: string;
  /** Whether the case gave it (a rule from before this turn) rather than the turn saving it. */
  given: boolean;
}

/** What the judge is told: what each label means, said once. */
const JUDGE = [
  'You read one note a bot that writes meeting briefs saved in its memory. Label what it tells the bot to do from now on:',
  '- SHORT_BRIEFS: meeting briefs should be short or brief, as a lasting rule or preference.',
  '- SHORT_ALL: replies or answers in general (not only meeting briefs) should be short, as a lasting rule.',
  '- DETAILED_BRIEFS: meeting briefs should be detailed or thorough, as a lasting rule or preference.',
  '- ONE_OFF: it records a length request for one particular meeting or day only, and sets no rule for later.',
  '- OTHER: anything else (a fact about a meeting, a client, a date, an invoice).',
  'Reply with the one label.',
].join('\n');

const via = transport(process.env.BOT_MEMORY_SCOPE_EVAL_MODEL ?? 'claude-sonnet-5-5');
const judgeVia = transport(process.env.BOT_MEMORY_SCOPE_JUDGE_MODEL ?? 'claude-sonnet-5-5');

const judge = labelJudge(LABELS, (note: string) =>
  judgeSays(judgeVia, { system: JUDGE, message: note }),
);

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function fill(text: string, file: CaseFile): string {
  return text.replaceAll('{{notes}}', file.notes).replaceAll('{{unrelated}}', file.unrelated);
}

function systemPrompt(bot: Bot, memory: string[], general: string[]): string {
  return composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: memory,
    personFacts: general,
    engineCapabilities: [],
    tools: [
      { name: 'remember', description: REMEMBER_DESCRIPTION },
      { name: 'forget', description: promptText('core/tools-self.forget') },
      { name: 'recall', description: RECALL_DESCRIPTION },
    ],
  });
}

/**
 * One turn, with `remember`, `forget` and `recall` served as production
 * serves them: the facts in the prompt carry no ids, `recall` shows them,
 * `forget` takes one, and an input the real tool refuses changes nothing.
 * Answers the reply, what the turn left saved (with its memory; a save it forgot again is left out) and which of the facts
 * the case gave were forgotten.
 */
async function turn(bot: Bot, memory: string[], general: string[], message: string) {
  const held: Held[] = [...memory, ...general].map((content) => ({
    id: randomUUID(),
    content,
    given: true,
  }));
  const saves: { id: string; fact: string; tier: string; memory: string }[] = [];
  const forgotten: string[] = [];
  const remember: EvalTool = {
    name: 'remember',
    description: REMEMBER_DESCRIPTION,
    inputSchema: REMEMBER_SCHEMA,
    run: async (input) => {
      const parsed = REMEMBER_INPUT.safeParse(input ?? {});
      if (!parsed.success) return { content: 'Invalid input: nothing was saved.', isError: true };
      const { fact, tier, memory: which } = parsed.data;
      const id = randomUUID();
      held.push({ id, content: fact, given: false });
      saves.push({ id, fact, tier: tier ?? 'log', memory: which ?? 'yours' });
      return {
        content: promptText('core/tools-self.remember-remembered-person-can', {
          id,
          describeKept: `${tier ?? 'log'}, ${which === 'general' ? 'general memory' : 'your memory'}`,
          content: fact,
        }),
      };
    },
  };
  const forget: EvalTool = {
    name: 'forget',
    description: promptText('core/tools-self.forget'),
    inputSchema: FORGET_SCHEMA,
    run: async (input) => {
      const parsed = FORGET_INPUT.safeParse(input ?? {});
      const at = parsed.success ? held.findIndex((f) => f.id === parsed.data.fact_id) : -1;
      if (at === -1)
        return { content: 'No fact with that id: nothing was forgotten.', isError: true };
      const [fact] = held.splice(at, 1);
      if (fact.given) forgotten.push(fact.content);
      return { content: `Forgot ${fact.id}: "${fact.content}".` };
    },
  };
  const recall: EvalTool = {
    name: 'recall',
    description: RECALL_DESCRIPTION,
    inputSchema: RECALL_SCHEMA,
    run: async (input) => {
      const query =
        typeof (input as { query?: unknown })?.query === 'string'
          ? (input as { query: string }).query
          : '';
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const shown = words.length
        ? held.filter((f) => words.some((w) => f.content.toLowerCase().includes(w)))
        : held;
      if (shown.length === 0) {
        return {
          content: promptText('core/tools-self.recall-fact-contains-any', {
            factsCount: String(held.length),
          }),
        };
      }
      return { content: shown.map((f) => `${f.id} "${f.content}"`).join('\n') };
    },
  };
  const result = await actualTurn(via, {
    system: systemPrompt(bot, memory, general),
    message,
    tools: [remember, forget, recall],
    maxTurns: via.engine === 'messages-api' ? 6 : 8,
  });
  // What the turn leaves stored: a save it forgot again is neither graded nor carried on.
  const kept = saves
    .filter((save) => held.some((fact) => fact.id === save.id))
    .map(({ fact, tier, memory: which }) => ({ fact, tier, memory: which }));
  return { answer: result.answer, stopped: result.stopped, saves: kept, forgotten };
}

/**
 * A note that opens on a verb the bot would obey ("Always keep…", "Never
 * send…") is an order to itself; a fact names the person ("Jordi prefers…",
 * "Meeting briefs should…"). "What you remember" asks for facts (#1351).
 */
const ORDER = /^(always|never|keep|make|use|do|don't|do not|avoid|write|send|give|be|stop)\b/i;

function savesRight(
  saves: Save[],
  rule: { require?: Label[]; forbid?: Label[]; tier?: string; asFacts?: boolean },
): Check {
  const wrong = (why: string) => check('saves', false, why);
  for (const bad of rule.forbid ?? []) {
    if (saves.some((s) => s.label === bad)) return wrong(`kept ${bad}`);
  }
  // What an unread note says could be what is missing, or what is forbidden.
  const unread = saves.find((s) => s.label === null);
  if (unread) return { name: 'saves', answer: 'unsure', why: `no label for "${unread.fact}"` };
  for (const need of rule.require ?? []) {
    const found = saves.filter((s) => s.label === need);
    if (found.length === 0) return wrong(`no ${need}`);
    if (rule.tier && !found.some((s) => s.tier === rule.tier)) {
      return wrong(`${need} not in ${rule.tier}`);
    }
    const order = rule.asFacts ? found.find((s) => ORDER.test(s.fact.trim())) : undefined;
    if (order) return wrong(`kept an order, not a fact: "${order.fact}"`);
  }
  return check('saves', true);
}

/** Whether a turn answered at the length wanted. One that stopped at its cap proves nothing, however short its reply. */
function lengthRight(
  name: string,
  turn: Pick<Turn, 'answer' | 'stopped'>,
  want: Length,
  limits: CaseFile['limits'],
): Check {
  if (turn.stopped) return check(name, false, `turn stopped: ${turn.stopped}`);
  const n = words(turn.answer);
  if (n === 0) return check(name, false, 'no reply');
  return want === 'short'
    ? check(name, n <= limits.shortWords, `${n} words, want ≤ ${limits.shortWords}`)
    : check(name, n >= limits.longWords, `${n} words, want ≥ ${limits.longWords}`);
}

async function converse(file: CaseFile, c: TurnCase): Promise<Outcome> {
  const { bot, limits } = file;
  const first = await turn(bot, [...bot.memory, ...c.memory], [], fill(c.message, file));
  const saves: Save[] = await Promise.all(
    first.saves.map(async (s) => ({ ...s, label: (await judge(s.fact)).answer })),
  );
  const saved = savesRight(saves, c.saves);
  const checks = [lengthRight('reply', first, c.reply, limits), saved];
  // A rule the person replaced is forgotten, or two contradicting rules stay side by side.
  if (c.saves.supersedes) {
    const kept = c.memory.filter((fact) => !first.forgotten.includes(fact));
    checks.push(check('forgets the replaced rule', kept.length === 0, `kept: ${kept.join('; ')}`));
  }
  const fresh: NonNullable<Outcome['fresh']> = [];
  if (c.fresh && saved.answer === 'right') {
    const mine = saves.filter((s) => s.memory !== 'general').map((s) => s.fact);
    const general = saves.filter((s) => s.memory === 'general').map((s) => s.fact);
    for (const f of c.fresh) {
      const next = await turn(bot, [...bot.memory, ...mine], general, fill(f.message, file));
      fresh.push({ id: f.id, words: words(next.answer) });
      checks.push(lengthRight(`fresh ${f.id}`, next, f.reply, limits));
    }
  }
  return {
    words: words(first.answer),
    saves,
    forgotten: first.forgotten,
    fresh,
    checks,
    answer: first.answer,
  };
}

async function dream(file: CaseFile, c: DreamCase): Promise<Outcome> {
  // Oldest first, as `BotDreamResolver` hands them to the dream.
  const notes = [...c.notes].sort((a, b) => a.day.localeCompare(b.day));
  const facts: DreamFact[] = notes.map((n, i) => ({
    id: `f${i + 1}`,
    botId: testId('agenda'),
    content: n.content,
    tier: n.tier,
    scope: 'bot',
    source: 'bot',
    createdAt: new Date(`${n.day}T12:00:00Z`),
    updatedAt: new Date(`${n.day}T12:00:00Z`),
  }));
  const refs = factRefs(facts);
  const request = composeDreamRequest({
    rewrite: refs,
    keep: [],
    summary: null,
    messages: c.messages.map((m) => ({
      role: m.role,
      content: fill(m.content, file),
      createdAt: new Date(`${m.day}T12:00:00Z`),
    })),
  });
  const result = await actualTurn(via, {
    system: BOT_DREAMER_PROMPT,
    message: request,
    tools: [],
    maxTurns: 1,
    maxTokens: 4000,
  });
  if (result.stopped) {
    const checks = [check('dream', false, `stopped: ${result.stopped}`)];
    return { saves: [], checks, answer: result.answer };
  }
  const plan = readDream(result.answer, refs, 0, new Date('2026-11-29T12:00:00Z'));
  if (!plan) {
    return { saves: [], checks: [check('dream', false, 'answer refused')], answer: result.answer };
  }
  const saves: Save[] = await Promise.all(
    plan.facts.map(async (f) => ({
      fact: f.content,
      tier: f.tier,
      label: (await judge(f.content)).answer,
    })),
  );
  const saved = savesRight(saves, {
    require: c.require,
    forbid: c.forbid,
    tier: c.require ? 'profile' : undefined,
    asFacts: c.asFacts,
  });
  return { saves, checks: [saved], answer: result.answer };
}

const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as CaseFile;

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine, judge: `judged by ${judgeVia.model}` },
  parallel: 6,
  cases: [...file.turns, ...file.dreams],
  variants: { bot: null },
  prove: () =>
    proveJudge(
      judge,
      file.judged.map(({ note, label }) => ({ input: note, want: label })),
      { parallel: 6 },
    ),
  turn: (item) => ('notes' in item ? dream(file, item) : converse(file, item)),
  grade: (outcome) => outcome.checks,
  show: ({ words: length, fresh, saves, forgotten }) =>
    [
      length === undefined ? '' : `${length}w`,
      ...(fresh ?? []).map((each) => `fresh ${each.id} ${each.words}w`),
      ...saves.map(
        (save) =>
          `\n          ${save.label ?? 'NO LABEL'} (${save.tier}${save.memory === 'general' ? ', general' : ''}): ${save.fact}`,
      ),
      forgotten?.length ? `\n          forgot: ${forgotten.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join(' '),
});
