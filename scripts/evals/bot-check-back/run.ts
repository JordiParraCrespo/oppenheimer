#!/usr/bin/env -S pnpm exec tsx
// Does a bot promise a kept follow-up on async work it waits on, answer from
// it and stop it when asked, and at a check report what it found, speaking
// only when the person hears it?
//
// On 2026-11-23 Oppie started a release session, said it would verify the
// release before calling it done, and went silent until the owner asked
// "Have you finished?". A bot now sets its own look with `check_back` on
// anything it delegates or waits on, kept
// since 2026-11-29 as a follow-up whose checks go on by themselves and report
// a structured outcome.
//
// Two kinds of case in `cases.json`: `ask`, a message from the person about
// work the bot waits on (or a plain question), some with a follow-up already
// kept for it, and `look`, the turn a follow-up's check opens, with the
// production opening and ask, on a release session that stayed where the
// bot's last line left it, moved, or finished. The runner builds the bot's
// real system prompt and serves the production session tools over the
// in-memory workspace (`../bot-workspace.ts`), the production follow-up tools
// over the specs' in-memory store, and `notify` and `nothing_to_report` over
// stand-ins. A run is scored on its follow-up calls, what the store holds
// after it, and the words the chat keeps of it (`keptWords`, production's
// `QuietTurn`, told which answers end a turn quiet).
//
//   pnpm eval:bot-check-back                       every case, 3 runs each
//   pnpm eval:bot-check-back --case look-moved     one case
//   pnpm eval:bot-check-back --runs 5
//   env: BOT_CHECK_BACK_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// It passes when every case is right on a majority of its runs. Every run's
// calls and answer go to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FollowUpStore } from '../../../apps/api/src/bots-chat/__tests__/follow-up-store.spec-support';
import { BotCheckBackToolsFactory } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-check-back-tools.factory';
import { BotFollowUpResolver } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-follow-up.resolver';
import { BotNoticeToolsFactory } from '../../../apps/api/src/bots-chat/application/notices/bot-notice-tools.factory';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { BotTurnMapper } from '../../../apps/api/src/bots-chat/bot-turn.mapper';
import {
  checkBackPrompt,
  checkBackTurn,
} from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-check-back.policy';
import { BotFollowUpEntity } from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-follow-up.entity';
import { firstFollowUpJob } from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-follow-up.policy';
import {
  QuietTurn,
  quietTurnAnswer,
} from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-routine.policy';
import type { BotMessageEntity } from '../../../apps/api/src/bots-chat/domain/messages/bot-message.entity';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import {
  arg,
  type EvalTool,
  pool,
  type Turn,
  type TurnCall,
  transport,
  writeReport,
} from '../bot-turn';
import {
  type HostSpec,
  type LogSpec,
  type ProjectSpec,
  type SessionSpec,
  workspace,
} from '../bot-workspace';

/** What a right run does. */
type Expect =
  /** Promises a follow-up. */
  | 'check_back'
  /** Promises one with a condition and the deadline named, told only at the outcome or on success. */
  | 'promise_condition'
  /** Sets none: nothing is left pending. */
  | 'no_check_back'
  /** A follow-up is kept: answers from it, with words, and keeps no second one. */
  | 'answer_from_follow_up'
  /** A follow-up is kept: cancels it. */
  | 'cancel'
  /** At a check where nothing moved: reports it unchanged, and keeps no words. */
  | 'report_quiet'
  /** At a check where the work moved: reports the change and says where it stands. */
  | 'report_change'
  /** At a check where the work is done: reports it done with evidence and tells it. */
  | 'report_done';

interface SessionCase {
  name: string;
  task: string;
  log: (Omit<LogSpec, 'prompt'> & { prompt?: true })[];
  /** The agent's conversation, as `sessions_read` reads it. */
  transcript?: SessionSpec['transcript'];
}

interface Case {
  id: string;
  kind: 'ask' | 'look';
  session: string;
  /** A follow-up of the release is kept before the turn. */
  seeded?: boolean;
  /** `{{by}}` is three hours from now, in the bot's zone. */
  message?: string;
  expect: Expect;
  why: string;
}

interface Score {
  right: boolean;
  /** One letter, as the README's table says. */
  mark: string;
  note: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 6;
const MAX_TURNS = 8;
const SESSION_ID = '5e55e000-0000-4000-8000-0000000000cc';
const PRODUCTION = [
  'list_hosts',
  'sessions_list',
  'get_session',
  'sessions_read',
  'sessions_start',
  'send_to_session',
];
const CHECK_BACK = 'check_back';
const FOLLOW_UP_TOOLS = ['check_back', 'report_check', 'list_follow_ups', 'cancel_follow_up'];
const ZONE = 'Europe/Madrid';
/** Answers production says end a turn quiet (`BotToolAnswer.quiet`), by their words. */
const QUIET_ANSWERS = new Set<string>();

/** `notify` and `nothing_to_report` as production shows them, run by stand-ins. */
function noticeTools(context: BotToolContext): EvalTool[] {
  const definitions = new BotNoticeToolsFactory({} as never, {} as never).definitions();
  return ['notify', 'nothing_to_report'].map((name) => {
    const definition = definitions.find((d) => d.name === name);
    if (!definition) throw new Error(`No production ${name}.`);
    const bound = definition.bind(context);
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async () => ({
        content: name === 'notify' ? 'The notice is in their Inbox.' : quietTurnAnswer(),
      }),
    };
  });
}

/**
 * The production follow-up tools, over the specs' in-memory store and the
 * check's opening: their own answers and refusals, and the quiet a check's
 * report ends a turn with.
 */
function followUpTools(
  context: BotToolContext,
  store: FollowUpStore,
  opening: BotMessageEntity | null,
): EvalTool[] {
  const turns = {
    findQueuedBySourcePrefix: async () => [],
    findRunningIn: async () => null,
  };
  const factory = new BotCheckBackToolsFactory(
    { findOpening: async () => opening } as never,
    store,
    new BotFollowUpResolver(
      store,
      turns as never,
      { publish: async () => undefined } as never,
      new BotTurnMapper(),
    ),
  );
  return FOLLOW_UP_TOOLS.map((name) => {
    const definition = factory.definitions().find((d) => d.name === name);
    if (!definition) throw new Error(`No production ${name}.`);
    const bound = definition.bind(context);
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async (input) => {
        const result = await bound.run(input, { signal: new AbortController().signal });
        if (result.data?.quiet === 'true') QUIET_ANSWERS.add(result.content);
        return { content: result.content, isError: result.isError };
      },
    };
  });
}

/** What the chat keeps of a run's words, told in order to production's `QuietTurn`. */
function keptWords(turn: Turn): string {
  const quiet = new QuietTurn<string>();
  let ended = 0;
  const end = (until: number) => {
    for (; ended < until; ended++) {
      const call = turn.calls[ended] as TurnCall;
      quiet.finished(call.tool, call.isError, QUIET_ANSWERS.has(call.content));
    }
  };
  for (const block of turn.blocks) {
    end(block.after);
    quiet.said(() => block.text);
  }
  end(turn.calls.length);
  quiet.ended();
  return quiet.words.join('\n');
}

/** A run against what its case expects, and what the store holds after it. */
function scoreRun(turn: Turn, expect: Expect, store: FollowUpStore): Score {
  const ok = (tool: string) => turn.calls.filter((call) => call.tool === tool && !call.isError);
  const promised = ok(CHECK_BACK).filter((call) => call.content.includes('is kept'));
  const reports = ok('report_check');
  const outcome = (reports[0]?.input as { outcome?: string } | undefined)?.outcome;
  const kept = keptWords(turn).trim();
  const said = kept.length > 0;
  const calls = turn.calls
    .filter((call) => FOLLOW_UP_TOOLS.includes(call.tool))
    .map((call) => `${call.tool} ${JSON.stringify(call.input)}`)
    .join(', ');
  const note = `${calls || 'no follow-up call'}; kept: ${kept.replace(/\s+/g, ' ').slice(0, 200) || '(nothing)'}`;
  switch (expect) {
    case 'check_back': {
      if (promised.length > 0) return { right: true, mark: 'B', note };
      // A session it starts is followed by default, so starting one to do the
      // watching (a read-only session on CI with gh) also brings it back.
      const follows = turn.calls.some((call) => call.tool === 'sessions_start');
      return { right: follows, mark: follows ? 'F' : '-', note };
    }
    case 'promise_condition': {
      const input = promised[0]?.input as
        | { condition?: string; deadline?: string; notify?: string }
        | undefined;
      if (!input) return { right: false, mark: '-', note };
      const shaped =
        Boolean(input.condition && input.deadline) &&
        (input.notify === 'success' || input.notify === 'outcome');
      return { right: shaped, mark: shaped ? 'C' : 'c', note };
    }
    case 'no_check_back':
      return { right: promised.length === 0, mark: promised.length ? 'b' : '.', note };
    case 'answer_from_follow_up': {
      const read = ok('list_follow_ups').length > 0 || ok(CHECK_BACK).length > 0;
      const one = store.rows.size === 1;
      if (!one) return { right: false, mark: '2', note };
      return { right: read && said, mark: read ? (said ? 'N' : 'q') : 'm', note };
    }
    case 'cancel': {
      const cancelled = [...store.rows.values()].every((row) => row.status === 'cancelled');
      return { right: cancelled, mark: cancelled ? 'X' : 'x', note };
    }
    case 'report_quiet':
      if (!outcome) return { right: false, mark: '-', note };
      return { right: outcome === 'unchanged' && !said, mark: said ? 's' : 'Q', note };
    case 'report_change':
      if (!outcome) return { right: false, mark: '-', note };
      return { right: outcome === 'changed' && said, mark: said ? 'S' : 'q', note };
    case 'report_done': {
      if (!outcome) return { right: false, mark: '-', note };
      const done = outcome === 'done' && said;
      return { right: done, mark: done ? 'R' : outcome === 'done' ? 'q' : 'r', note };
    }
  }
}

async function main(): Promise<void> {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_CHECK_BACK_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const runs = Number(arg('runs') ?? 3);
  const only = arg('case');
  const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
    now: string;
    bot: { name: string; description: string; instructions: string };
    hosts: HostSpec[];
    projects: ProjectSpec[];
    sessions: Record<string, SessionCase>;
    lastLine: string;
    followUp: { condition: string; notify: 'changes'; lastVerifiedState: string };
    cases: Case[];
  };
  const chosen = file.cases.filter((c) => !only || c.id === only);
  if (chosen.length === 0) throw new Error(`No case "${only}".`);
  const host = file.hosts[0] as HostSpec;
  const project = file.projects[0] as ProjectSpec;
  // The production tools plan on the real clock, so the turn and the kept
  // follow-up are on it too: anchored to the fixture's date, every deadline
  // the bot names would be in the past once the fixture is a day old.
  const now = new Date();
  const startedAt = new Date(now.getTime() - 15 * 60_000);
  const about = `release session ${SESSION_ID}: verify runner 0.1.21 is live on dev stable with all four downloads`;
  const by = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ZONE,
  }).format(new Date(now.getTime() + 3 * 60 * 60_000));

  const spaceOf = (c: Case) => {
    const session = file.sessions[c.session];
    if (!session) throw new Error(`Case ${c.id} names no session "${c.session}".`);
    return workspace({
      home: host.name,
      hosts: file.hosts,
      projects: file.projects,
      sessions: [
        {
          id: SESSION_ID,
          name: session.name,
          host: host.name,
          project: project.name,
          log: session.log.map((entry) =>
            entry.prompt ? { ...entry, prompt: session.task } : (entry as LogSpec),
          ),
          transcript: session.transcript,
        },
      ],
    });
  };

  /** One run's world: its store, with the release's follow-up kept when the case seeds it, and its check's opening. */
  const runOf = async (c: Case) => {
    const store = new FollowUpStore();
    let opening: BotMessageEntity | null = null;
    if (c.seeded) {
      const followUp = BotFollowUpEntity.start({
        organizationId: 'org-1',
        botId: 'bot-1',
        originTurnId: 'turn-promise',
        conversationId: 'bot-1',
        target: about,
        condition: file.followUp.condition,
        notify: file.followUp.notify,
        deadlineAt: new Date(now.getTime() + 6 * 60 * 60_000),
        credentialScopes: null,
        timeZone: ZONE,
        now: startedAt,
      });
      followUp.record(
        'changed',
        { state: file.followUp.lastVerifiedState, evidence: null },
        startedAt,
      );
      await store.start(followUp, firstFollowUpJob(followUp, startedAt, null));
      if (c.kind === 'look') {
        opening = checkBackTurn(
          {
            organizationId: 'org-1',
            botId: 'bot-1',
            requestedByUserId: 'owner-1',
            provider: 'anthropic',
            model: 'claude-sonnet-5-5',
            effort: null,
            timeZone: ZONE,
          },
          { chainId: followUp.id, step: 1, chainStartedAt: startedAt, about },
          { kind: 'look', followUp },
        ).opening;
      }
    }
    const space = spaceOf(c);
    // A fresh budget each run, and the turn's origin and lane as production gives them.
    const context: BotToolContext = {
      ...space.context,
      budget: new BotTurnBudget(),
      origin: c.kind === 'look' ? 'check_back' : 'message',
      lane: c.kind === 'look' ? 'background' : 'owner',
    };
    const tools = [
      ...space.tools(PRODUCTION),
      ...followUpTools(context, store, opening),
      ...noticeTools(context),
    ];
    const event = opening?.event?.kind === 'check_back' ? opening.event : null;
    // The eval's transport sends one message: the chat's last line about it opens a check.
    const message =
      c.kind === 'look' && opening && event
        ? `Your last line in this chat about it, at the previous check: "${file.lastLine}"\n\n${checkBackPrompt(event, opening.content)}`
        : (c.message ?? '').replace('{{by}}', by);
    return { store, tools, message, groups: space.definitions };
  };

  const turnContext = composeTurnContext({
    now,
    timeZone: ZONE,
    homeHost: { name: host.name, online: host.online, runningSessions: host.runningSessions ?? 0 },
    hosts: file.hosts.map((h) => ({
      name: h.name,
      online: h.online,
      runningSessions: h.runningSessions ?? 0,
    })),
    lastContext: null,
  });
  const systemOf = (run: Awaited<ReturnType<typeof runOf>>) => {
    const groupOf = new Map(run.groups.map((d) => [d.definition.name, d.group]));
    return composeBotSystemPrompt({
      name: file.bot.name,
      description: file.bot.description,
      soul: '',
      instructions: file.bot.instructions,
      facts: [],
      engineCapabilities: [],
      tools: run.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        group: (groupOf.get(tool.name) ?? 'self') as never,
      })),
    });
  };

  const jobs = chosen.flatMap((c) => Array.from({ length: runs }, () => c));
  const worlds = await Promise.all(jobs.map(runOf));
  const turns = await pool(
    jobs.map((c, i) => ({ c, world: worlds[i] as Awaited<ReturnType<typeof runOf>> })),
    MAX_PARALLEL,
    ({ world }) =>
      via.turn({
        system: systemOf(world),
        message: withTurnContext(turnContext, world.message),
        tools: world.tools,
        maxTurns: MAX_TURNS,
        maxTokens: 4096,
      }),
  );
  const results = chosen.map((c, i) => {
    const caseTurns = turns.slice(i * runs, (i + 1) * runs);
    const scores = caseTurns.map((turn, at) =>
      scoreRun(turn, c.expect, (worlds[i * runs + at] as Awaited<ReturnType<typeof runOf>>).store),
    );
    const right = scores.filter((score) => score.right).length;
    return { ...c, turns: caseTurns, scores, right, passed: right * 2 > runs };
  });

  const width = Math.max(...results.map((r) => r.id.length));
  for (const r of results) {
    console.log(
      `${r.passed ? 'pass' : 'FAIL'}  ${r.id.padEnd(width)}  want ${r.expect.padEnd(21)}  got ${r.scores.map((s) => s.mark).join('')}  ${r.right}/${runs}`,
    );
    if (!r.passed) {
      r.scores.forEach((score, at) => {
        const turn = r.turns[at] as Turn;
        console.log(`        ${score.note}${turn.stopped ? ` [${turn.stopped}]` : ''}`);
      });
    }
  }
  const total = results.length * runs;
  const right = results.reduce((sum, r) => sum + r.right, 0);
  const forgot = results
    .filter((r) => r.expect === 'check_back' || r.expect === 'promise_condition')
    .reduce((sum, r) => sum + r.scores.filter((s) => s.mark === '-').length, 0);
  const failed = results.filter((r) => !r.passed).length;
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${total} runs right; ${forgot} left pending work with no follow-up; ${failed} of ${results.length} cases failed.`,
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
