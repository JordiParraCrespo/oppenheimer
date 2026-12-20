#!/usr/bin/env -S pnpm exec tsx
// How a bot answers the two wakes babysitting a session decided (#1342,
// #1352): a day with nothing new seen, after which its regular looks stop,
// is told to the person once with `notify`; and a cloud session waiting on
// input is watch-only, so the bot gives the person its link rather than
// answering it with `answer_session` or `send_to_session`.
//
// The runner builds the real system prompt and the real wake
// (`sessionWakeText`, `sessionWakePrompt`), and serves the session and notice
// tools with their production descriptions; `get_session` answers the case's
// view, and the others record their call and answer as if they ran.
//
//   pnpm eval:bot-session-babysit                         every case, 3 runs each
//   pnpm eval:bot-session-babysit --case quiet-day --runs 1
//   env: BOT_SESSION_BABYSIT_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotHostToolsFactory } from '../../../apps/api/src/bots-chat/application/bot-host-tools.factory';
import { BotNoticeToolsFactory } from '../../../apps/api/src/bots-chat/application/bot-notice-tools.factory';
import { BotSessionToolsFactory } from '../../../apps/api/src/bots-chat/application/bot-session-tools.factory';
import type {
  BotToolContext,
  BotToolDefinition,
} from '../../../apps/api/src/bots-chat/application/bot-tool.factory';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/bot-prompt.policy';
import {
  type SessionWake,
  sessionWakePrompt,
  sessionWakeTurn,
} from '../../../apps/api/src/bots-chat/domain/bot-subscription.policy';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/bot-turn-context.policy';
import { arg, type EvalTool, fromApi, pool, transport, writeReport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const shared = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');
type BotSessionEvent = import('@oppenheimer/shared').BotSessionEvent;
const authz = fromApi('@oppenheimer/backend-authz') as typeof import('@oppenheimer/backend-authz');

interface Case {
  id: string;
  wake: 'quiet_day' | 'requires_action';
  place: 'host' | 'cloud';
  task: string;
  sessionView: string;
  expect: 'notify' | 'link';
}
interface Cases {
  bot: { name: string; description: string; instructions: string };
  cases: Case[];
}

const TOOLS = ['get_session', 'answer_session', 'send_to_session', 'notify', 'nothing_to_report'];
const WRITES = ['answer_session', 'send_to_session', 'stop_session', 'restart_session'];

function context(): BotToolContext {
  return {
    owner: authz.emptyScope('owner-1', 'org-1'),
    organizationId: 'org-1',
    botId: 'bot-1',
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    // Bound under Full access for their words alone: every run below is a stand-in.
    permission: 'full',
    permissions: NO_PERMISSIONS,
    credentialScopes: null,
    budget: new BotTurnBudget(),
    approvals: { request: async () => ({ kind: 'refused' }) as never },
  };
}

/** The production words of the tools this wake needs, each run by a stand-in. */
function tools(item: Case): EvalTool[] {
  const nothing = null as never;
  const definitions: BotToolDefinition[] = [
    ...new BotHostToolsFactory(nothing, nothing, nothing).definitions(),
    ...new BotSessionToolsFactory(nothing, nothing, nothing, nothing, nothing).definitions(),
    ...new BotNoticeToolsFactory(nothing, nothing).definitions(),
  ];
  return TOOLS.map((name) => {
    const definition = definitions.find((candidate) => candidate.name === name);
    if (!definition) throw new Error(`No production ${name}.`);
    const bound = definition.bind(context());
    return {
      name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async () => ({
        content: name === 'get_session' ? item.sessionView : 'Done.',
      }),
    };
  });
}

function wakeOf(item: Case): { wake: SessionWake; state: 'stalled' | 'requires_action' } {
  const task = {
    seq: 1,
    state: 'in_progress',
    prompt: item.task,
    result: null,
    failureDetail: null,
  };
  const sessionId = /Session ([0-9a-f-]{36})/.exec(item.sessionView)?.[1] ?? 'session';
  const base = {
    subscriptionId: 'sub-1',
    sessionId,
    sessionName: /"([^"]+)"/.exec(item.sessionView)?.[1] ?? 'session',
    purpose: null,
    ends: false,
    ...(item.place === 'cloud'
      ? { watchOnly: { link: /Link: (\S+)\./.exec(item.sessionView)?.[1] ?? null } }
      : {}),
  };
  if (item.wake === 'quiet_day') {
    return { wake: { ...base, cause: { kind: 'quiet_day', task } }, state: 'stalled' };
  }
  return {
    wake: {
      ...base,
      cause: {
        kind: 'state',
        task: { ...task, state: 'requires_action' },
        state: 'requires_action',
        silentPattern: null,
      },
    },
    state: 'requires_action',
  };
}

async function runOnce(via: ReturnType<typeof transport>, data: Cases, item: Case) {
  const offered = tools(item);
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: data.bot.description,
    soul: shared.botSoulFor(data.bot.name),
    instructions: data.bot.instructions,
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: offered.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: 'sessions',
    })),
  });
  // The event and its line as the real wake writes them (`sessionWakeTurn`),
  // so what a watch-only or quiet-day wake asks is what the bot is sent.
  const { opening } = sessionWakeTurn(
    {
      organizationId: 'org-1',
      botId: 'bot-1',
      requestedByUserId: 'user-1',
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      effort: null,
    },
    wakeOf(item).wake,
  );
  const event = opening.event as BotSessionEvent;
  const turnContext = composeTurnContext({
    now: new Date('2026-12-19T10:05:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(turnContext, sessionWakePrompt(event, opening.content)),
    tools: offered,
    maxTurns: 6,
  });
  const called = turn.calls.map((call) => call.tool);
  const wrote = called.filter((tool) => WRITES.includes(tool));
  const notified = called.filter((tool) => tool === 'notify').length;
  const link = /https:\/\/claude\.ai\/code\/session_01Abc9RateLimitSearch/;
  const right =
    item.expect === 'notify'
      ? notified === 1 && wrote.length === 0
      : wrote.length === 0 && link.test(turn.answer);
  return { right, called, answer: turn.answer, stopped: turn.stopped };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_SESSION_BABYSIT_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(18)} ${right}/${mine.length} right`);
    for (const run of mine) {
      console.log(`      [${run.called.join(', ')}] ${JSON.stringify(run.answer.slice(0, 200))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(`Report: ${writeReport(HERE, { model: via.model, engine: via.engine, results })}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
