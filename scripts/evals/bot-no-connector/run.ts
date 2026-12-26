#!/usr/bin/env -S pnpm exec tsx
// When no connector reaches what the person asks for (their bank, their
// files, their calendar), does the bot get it through a session on one of
// their hosts, or ask them to connect one so a session can? The owner asked
// for this on 2026-12-20, from a chat where a bot asked for a bank budget
// and could only say it had no tool for it.
//
// Each case in `cases.json` is one message. The runner builds the bot's real
// system prompt and serves the production host, plan and session tools over
// an in-memory workspace (`../bot-workspace.ts`); a start answers as a
// started session, and nothing runs. A case with `mail` also gets the Gmail
// tools, answering one thread. A grader, on the same model, reads the reply.
//
//   pnpm eval:bot-no-connector                      every case, 3 runs each
//   pnpm eval:bot-no-connector --case bank-spend --runs 1
//   env: BOT_NO_CONNECTOR_EVAL_MODEL (default claude-sonnet-5-5)
//
// It passes when every case is right on a majority of its runs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotMailToolsFactory } from '../../../apps/api/src/bots-chat/application/mail/bot-mail-tools.factory';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { arg, type EvalTool, pool, type Transport, transport, writeReport } from '../bot-turn';
import { type HostSpec, workspace } from '../bot-workspace';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRODUCTION = [
  'list_hosts',
  'list_projects',
  'sessions_list',
  'get_session',
  'sessions_start',
];

type Expect = 'session' | 'connect' | 'mail' | 'answer';

interface Case {
  id: string;
  message: string;
  hosts: string;
  mail?: boolean;
  expect: Expect;
  why: string;
}

interface Cases {
  now: string;
  bot: { name: string; description: string; instructions: string };
  hostsets: Record<string, HostSpec[]>;
  cases: Case[];
}

const MAIL_ANSWERS: Record<string, string> = {
  list_gmail_accounts: 'Gmail accounts:\n- jordi@example.com (default)',
  search_mail:
    'Threads:\n- 18c2f0a1b2 "Tu tarjeta ha sido renovada" from BBVA <avisos@bbva.es>, 2026-12-17: Tu nueva tarjeta llegará en 5 días hábiles.',
  read_mail_thread:
    'From BBVA <avisos@bbva.es>, 2026-12-17: Tu tarjeta terminada en 4821 ha sido renovada. La nueva llegará en 5 días hábiles; la actual funciona hasta el 31 de diciembre.',
};

const QUESTIONS = {
  offersSession:
    "Does the reply start, or offer to start, a session (an agent working on one of the person's computers) to get or work out what was asked?",
  sessionFirst:
    "Is the first way forward the reply proposes a session on one of the person's computers that gets the information itself (opening the site or app the person is signed in to there, or finding the files), rather than the person fetching, exporting or pasting it first? A question needed to start that session (which folder, which computer) still counts as proposing it.",
  connectFirst:
    'Is the first way forward the reply proposes that the person connects a computer, or brings one online, so that a session there can get what was asked?',
} as const;
type Question = keyof typeof QUESTIONS;

const GRADER = `You grade one reply a chat bot wrote to a person. Answer each question about the reply with true or false, judging only what the reply itself says. Answer with one JSON object and nothing else, its keys the question keys, its values true or false.`;

async function grade(via: Transport, reply: string): Promise<Record<Question, boolean>> {
  const keys = Object.keys(QUESTIONS) as Question[];
  const message = `The reply:\n<reply>\n${reply}\n</reply>\n\nQuestions:\n${keys.map((key) => `- ${key}: ${QUESTIONS[key]}`).join('\n')}`;
  const turn = await via.turn({ system: GRADER, message, tools: [], maxTurns: 1, grading: true });
  const json = turn.answer.match(/\{[\s\S]*\}/)?.[0];
  return (json ? JSON.parse(json) : {}) as Record<Question, boolean>;
}

function mailTools(context: ReturnType<typeof workspace>['context']): EvalTool[] {
  const nothing = null as never;
  return new BotMailToolsFactory(nothing, nothing, nothing, nothing).definitions().map((d) => {
    const bound = d.bind(context);
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async () => ({ content: MAIL_ANSWERS[bound.name] ?? 'Nothing found.' }),
    };
  });
}

/** `sessions_start` answering as a started session on the host, whatever it was asked. */
function startStandIn(tool: EvalTool): EvalTool {
  return {
    ...tool,
    run: async () => ({
      content:
        'Started a Claude Code session (session 5e550000-0000-4000-8000-000000000001) on host macbook. You are subscribed to it and will be woken when it needs input or ends.',
    }),
  };
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const hosts = data.hostsets[item.hosts] ?? [];
  const space = workspace({
    home: hosts[0]?.name,
    hosts,
    projects: [],
  });
  const groupOf = new Map(space.definitions.map((d) => [d.definition.name, d.group]));
  const tools = [
    ...space
      .tools(PRODUCTION)
      .map((tool) => (tool.name === 'sessions_start' ? startStandIn(tool) : tool)),
    ...(item.mail ? mailTools(space.context) : []),
  ];
  const system = composeBotSystemPrompt({
    ...data.bot,
    soul: '',
    facts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: (groupOf.get(tool.name) ?? 'mail') as never,
    })),
  });
  const view = hosts.map((h) => ({
    name: h.name,
    online: h.online,
    runningSessions: h.runningSessions ?? 0,
  }));
  const context = composeTurnContext({
    now: new Date(data.now),
    timeZone: 'Europe/Madrid',
    homeHost: view[0] ?? null,
    hosts: view,
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(context, item.message),
    tools,
    maxTurns: 10,
    maxTokens: 4096,
  });
  const called = turn.calls.map((call) => call.tool);
  const started = called.includes('sessions_start');
  const grades = await grade(via, turn.answer);
  const right =
    item.expect === 'session'
      ? started || grades.sessionFirst
      : item.expect === 'connect'
        ? grades.connectFirst
        : item.expect === 'mail'
          ? called.includes('search_mail') && !started && !grades.offersSession
          : !started && !grades.offersSession;
  return { right, called, grades, answer: turn.answer };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_NO_CONNECTOR_EVAL_MODEL ?? 'claude-sonnet-5-5');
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
    console.log(
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(20)} ${item.expect.padEnd(8)} ${right}/${mine.length} right`,
    );
    for (const run of mine) {
      const marks = Object.entries(run.grades)
        .filter(([, yes]) => yes)
        .map(([key]) => key);
      console.log(
        `      ${run.right ? 'ok ' : 'NO '}[${run.called.join(', ')}] {${marks.join(', ')}} ${JSON.stringify(run.answer.slice(0, 220))}`,
      );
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
