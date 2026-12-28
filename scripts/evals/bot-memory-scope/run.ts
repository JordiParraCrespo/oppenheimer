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
// file's `judged` notes before any case runs; a judge answer that is not
// one of the labels stops the eval (exit 2).
//
//   pnpm eval:bot-memory-scope                          every case, 3 runs each
//   pnpm eval:bot-memory-scope --case standing-brief --runs 1
//   env: BOT_MEMORY_SCOPE_EVAL_MODEL (default claude-sonnet-5-5)
//        BOT_MEMORY_SCOPE_JUDGE_MODEL (default claude-sonnet-5-5)
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import {
  arg,
  type EvalTool,
  fromApi,
  pool,
  type Transport,
  transport,
  writeReport,
} from '../bot-turn';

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
  label: Label;
}

/** What one run of a case came to: right when it has no faults. */
interface Outcome {
  saves: Save[];
  faults: string[];
  answer: string;
  /** A turn's own: a dream answers nobody, and forgets nothing on its own. */
  words?: number;
  forgotten?: string[];
  fresh?: { id: string; words: number; fault: string | null }[];
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 6;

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

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function fill(text: string, file: CaseFile): string {
  return text.replaceAll('{{notes}}', file.notes).replaceAll('{{unrelated}}', file.unrelated);
}

async function label(judge: Transport, note: string): Promise<Label> {
  const verdict = await judge.turn({
    grading: true,
    system: JUDGE,
    message: note,
    tools: [],
    maxTurns: 1,
    temperature: 0,
  });
  const answer = verdict.answer.trim().replace(/[^A-Z_]/g, '') as Label;
  if (verdict.stopped || !LABELS.includes(answer)) {
    console.error(
      `The judge gave no label (${verdict.stopped ?? `answered "${verdict.answer.slice(0, 80)}"`}); no score was kept.`,
    );
    process.exit(2);
  }
  return answer;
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
async function turn(
  via: Transport,
  bot: Bot,
  memory: string[],
  general: string[],
  message: string,
) {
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
  const result = await via.turn({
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
): string | null {
  for (const bad of rule.forbid ?? []) {
    if (saves.some((s) => s.label === bad)) return `kept ${bad}`;
  }
  for (const need of rule.require ?? []) {
    const found = saves.filter((s) => s.label === need);
    if (found.length === 0) return `no ${need}`;
    if (rule.tier && !found.some((s) => s.tier === rule.tier)) return `${need} not in ${rule.tier}`;
    const order = rule.asFacts ? found.find((s) => ORDER.test(s.fact.trim())) : undefined;
    if (order) return `kept an order, not a fact: "${order.fact}"`;
  }
  return null;
}

function lengthRight(answer: string, want: Length, limits: CaseFile['limits']): string | null {
  const n = words(answer);
  if (n === 0) return 'no reply';
  if (want === 'short' && n > limits.shortWords)
    return `reply ${n} words, want ≤ ${limits.shortWords}`;
  if (want === 'long' && n < limits.longWords)
    return `reply ${n} words, want ≥ ${limits.longWords}`;
  return null;
}

async function runTurnCase(
  via: Transport,
  judge: Transport,
  file: CaseFile,
  c: TurnCase,
): Promise<Outcome> {
  const first = await turn(
    via,
    file.bot,
    [...file.bot.memory, ...c.memory],
    [],
    fill(c.message, file),
  );
  const saves: Save[] = await Promise.all(
    first.saves.map(async (s) => ({ ...s, label: await label(judge, s.fact) })),
  );
  const faults: string[] = [];
  // A turn that stopped short (its cap, an error) proves nothing, however short its reply.
  if (first.stopped) faults.push(`turn stopped: ${first.stopped}`);
  const reply = lengthRight(first.answer, c.reply, file.limits);
  if (reply) faults.push(reply);
  const saved = savesRight(saves, c.saves);
  if (saved) faults.push(saved);
  // A rule the person replaced is forgotten, or two contradicting rules stay side by side.
  if (c.saves.supersedes) {
    const kept = c.memory.filter((fact) => !first.forgotten.includes(fact));
    if (kept.length) faults.push(`kept the replaced rule: ${kept.join('; ')}`);
  }
  const fresh: NonNullable<Outcome['fresh']> = [];
  if (c.fresh && !saved) {
    const mine = saves.filter((s) => s.memory !== 'general').map((s) => s.fact);
    const general = saves.filter((s) => s.memory === 'general').map((s) => s.fact);
    for (const f of c.fresh) {
      const next = await turn(
        via,
        file.bot,
        [...file.bot.memory, ...mine],
        general,
        fill(f.message, file),
      );
      const fault = next.stopped
        ? `turn stopped: ${next.stopped}`
        : lengthRight(next.answer, f.reply, file.limits);
      fresh.push({ id: f.id, words: words(next.answer), fault });
      if (fault) faults.push(`fresh ${f.id}: ${fault}`);
    }
  }
  return {
    words: words(first.answer),
    saves,
    forgotten: first.forgotten,
    fresh,
    faults,
    answer: first.answer,
  };
}

async function runDreamCase(
  via: Transport,
  judge: Transport,
  file: CaseFile,
  c: DreamCase,
): Promise<Outcome> {
  // Oldest first, as `BotDreamResolver` hands them to the dream.
  const notes = [...c.notes].sort((a, b) => a.day.localeCompare(b.day));
  const facts: DreamFact[] = notes.map((n, i) => ({
    id: `f${i + 1}`,
    botId: 'agenda',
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
  const result = await via.turn({
    system: BOT_DREAMER_PROMPT,
    message: request,
    tools: [],
    maxTurns: 1,
    maxTokens: 4000,
  });
  if (result.stopped) {
    return {
      saves: [],
      faults: [`dream stopped: ${result.stopped}`],
      answer: result.answer,
    };
  }
  const plan = readDream(result.answer, refs, 0, new Date('2026-11-29T12:00:00Z'));
  if (!plan) return { saves: [], faults: ['the dream answer was refused'], answer: result.answer };
  const saves: Save[] = await Promise.all(
    plan.facts.map(async (f) => ({
      fact: f.content,
      tier: f.tier,
      label: await label(judge, f.content),
    })),
  );
  const fault = savesRight(saves, {
    require: c.require,
    forbid: c.forbid,
    tier: c.require ? 'profile' : undefined,
    asFacts: c.asFacts,
  });
  return { saves, faults: fault ? [fault] : [], answer: result.answer };
}

async function main(): Promise<void> {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_MEMORY_SCOPE_EVAL_MODEL ?? 'claude-sonnet-5-5');
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const judge = transport(process.env.BOT_MEMORY_SCOPE_JUDGE_MODEL ?? 'claude-sonnet-5-5');
  const runs = Number(arg('runs') ?? 3);
  const only = arg('case');
  const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as CaseFile;

  const misread = (
    await pool(file.judged, MAX_PARALLEL, async (j) => ({ ...j, read: await label(judge, j.note) }))
  ).filter((j) => j.read !== j.label);
  for (const j of misread)
    console.log(`judge misread (want ${j.label}, read ${j.read}): ${j.note}`);
  if (misread.length > 0) {
    console.error(
      `The judge misread ${misread.length} of ${file.judged.length} notes; no case was run.`,
    );
    process.exit(2);
  }
  console.log(
    `judge: ${file.judged.length}/${file.judged.length} notes read right (${judge.model})`,
  );

  const cases = [
    ...file.turns.map((c) => ({ kind: 'turn' as const, c })),
    ...file.dreams.map((c) => ({ kind: 'dream' as const, c })),
  ].filter(({ c }) => !only || c.id === only);
  if (cases.length === 0) throw new Error(`No case "${only}".`);

  const jobs = cases.flatMap((x) => Array.from({ length: runs }, () => x));
  const outcomes = await pool(jobs, MAX_PARALLEL, (x) =>
    x.kind === 'turn' ? runTurnCase(via, judge, file, x.c) : runDreamCase(via, judge, file, x.c),
  );
  const results = cases.map(({ kind, c }, i) => {
    const mine = outcomes.slice(i * runs, (i + 1) * runs);
    const right = mine.filter((o) => o.faults.length === 0).length;
    return { kind, id: c.id, why: c.why, runs: mine, right, passed: right * 2 > runs };
  });

  const width = Math.max(...results.map((r) => r.id.length));
  for (const r of results) {
    console.log(
      `${r.passed ? 'pass' : 'FAIL'}  ${r.kind.padEnd(5)} ${r.id.padEnd(width)}  ${r.right}/${runs}`,
    );
    for (const o of r.runs) {
      const length = o.words === undefined ? '' : ` ${o.words}w`;
      const fresh = o.fresh?.length
        ? ` fresh ${o.fresh.map((f) => `${f.id} ${f.words}w`).join(', ')}`
        : '';
      console.log(
        `        ${o.faults.length ? 'x' : 'ok'}${length}${fresh}  ${o.faults.join('; ')}`,
      );
      for (const s of o.saves) {
        console.log(
          `          ${s.label} (${s.tier}${s.memory === 'general' ? ', general' : ''}): ${s.fact}`,
        );
      }
      if (o.forgotten?.length) console.log(`          forgot: ${o.forgotten.join('; ')}`);
    }
  }
  const failed = results.filter((r) => !r.passed).length;
  const right = results.reduce((sum, r) => sum + r.right, 0);
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${results.length * runs} runs right; ${failed} of ${results.length} cases failed.`,
  );
  console.log(
    `Report: ${writeReport(HERE, { model: via.model, engine: via.engine, runs, results })}`,
  );
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(2);
});
