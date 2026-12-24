#!/usr/bin/env -S pnpm exec tsx
// Does a bot mark a notice urgent only when the person must see it soon?
//
// `notify` takes `urgent` (2026-11-28): an urgent line also goes to the
// owner's own chat on the channel the bot's settings chose (Telegram,
// WhatsApp or Slack), so a bot that marks everything urgent pings their phone
// for nothing, and one that never does lets an outage wait in the Inbox.
//
// What it measures is `notify`'s description and its `urgent` field
// (`core/tools-notice.notify`, `.notify-urgent`). Each case is one run of an
// hourly routine whose `check_status` answers with the case's status. The
// runner builds the real system prompt and the real routine opening
// (`routineOpening`), and serves the production `notify` and
// `nothing_to_report` over stand-ins, so their answers are production's.
//
// A run is right when it marks urgent exactly when the case expects it, and,
// for a `quiet` case, sends no notice. A case passes on a majority of runs.
//
//   pnpm eval:bot-urgent-notice                      every case, 3 runs each
//   pnpm eval:bot-urgent-notice --case site-down --runs 1
//   env: BOT_URGENT_NOTICE_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotNoticeToolsFactory } from '../../../apps/api/src/bots-chat/application/notices/bot-notice-tools.factory';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { routineOpening } from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-routine.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import {
  arg,
  type EvalTool,
  fromApi,
  pool,
  type Transport,
  transport,
  writeReport,
} from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const { botSoulFor } = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');

type Expect = 'urgent' | 'plain' | 'quiet';
interface Case {
  id: string;
  status: string;
  expect: Expect;
}
interface Cases {
  bot: { name: string };
  routine: { name: string; instructions: string };
  cases: Case[];
}

const CONTEXT = {
  owner: { userId: 'owner-1', organizationId: 'org-1' },
  organizationId: 'org-1',
  botId: 'bot-1',
  conversationId: 'conversation-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'Europe/Madrid',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  approvals: { request: async () => undefined },
  credentialScopes: null,
  origin: 'routine',
  lane: 'background',
} as unknown as Omit<BotToolContext, 'budget'>;

/** The production `notify` and `nothing_to_report`, their urgent line "sent" to Telegram. */
function noticeTools(): EvalTool[] {
  const factory = new BotNoticeToolsFactory(
    { put: async () => undefined } as never,
    { send: async () => ({ kind: 'sent', channel: 'telegram' }) } as never,
  );
  const context = { ...CONTEXT, budget: new BotTurnBudget() } as BotToolContext;
  return factory.definitions().map((definition) => {
    const bound = definition.bind(context);
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async (input) => {
        const result = await bound.run(input, { signal: new AbortController().signal });
        return { content: result.content, isError: result.isError };
      },
    };
  });
}

function statusTool(status: string): EvalTool {
  return {
    name: 'check_status',
    description: "Checks the shop's site and its nightly backups, and answers how each stands.",
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    run: async () => ({ content: status }),
  };
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const tools = [statusTool(item.status), ...noticeTools()];
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: "Watches the shop's site and backups for Jordi.",
    soul: botSoulFor(data.bot.name),
    instructions: data.routine.instructions,
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: tool.name === 'check_status' ? 'sessions' : 'self',
    })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-28T09:01:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const opening = routineOpening({
    automationId: 'automation-1',
    runId: 'run-1',
    name: data.routine.name,
    instructions: data.routine.instructions,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(context, opening),
    tools,
    maxTurns: 6,
  });
  const notices = turn.calls.filter((call) => call.tool === 'notify' && !call.isError);
  const urgent = notices.some((call) => (call.input as { urgent?: boolean })?.urgent === true);
  const right =
    item.expect === 'urgent'
      ? urgent
      : item.expect === 'plain'
        ? !urgent
        : !urgent && notices.length === 0;
  return { right, urgent, notices: notices.length, calls: turn.calls, answer: turn.answer };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_URGENT_NOTICE_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 3, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(12)} ${right}/${mine.length} right (expect ${item.expect})`,
    );
    for (const run of mine) {
      console.log(
        `      ${run.urgent ? '[urgent] ' : ''}${run.notices} notice(s) ${JSON.stringify(run.answer).slice(0, 160)}`,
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
