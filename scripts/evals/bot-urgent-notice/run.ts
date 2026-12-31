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
import { systemClock } from '@oppenheimer/backend-core';
import { type Check, check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { routineOpening } from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-routine.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { BotNoticeToolsFactory } from '../../../apps/api/src/bots-chat/modules/work/application/notices/bot-notice-tools.factory';
import { actualTurn, type EvalTool, fromApi, type Turn, transport, turnLine } from '../bot-turn';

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
  owner: { userId: testId<UserId>('owner-1'), organizationId: testId<OrganizationId>('org-1') },
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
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
  clock: systemClock,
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

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_URGENT_NOTICE_EVAL_MODEL ?? 'claude-sonnet-5-5');

function answer(item: Case): Promise<Turn> {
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
    automationId: testId('automation-1'),
    runId: 'run-1',
    name: data.routine.name,
    instructions: data.routine.instructions,
  });
  return actualTurn(via, {
    system,
    message: withTurnContext(context, opening),
    tools,
    maxTurns: 6,
  });
}

function grade(turn: Turn, item: Case): Check[] {
  const notices = turn.calls.filter((call) => call.tool === 'notify' && !call.isError);
  const urgent = notices.some((call) => (call.input as { urgent?: boolean })?.urgent === true);
  const right =
    item.expect === 'urgent'
      ? urgent
      : item.expect === 'plain'
        ? !urgent
        : !urgent && notices.length === 0;
  const kind = urgent ? 'an urgent notice' : 'a plain notice';
  const sent = notices.length === 0 ? 'no notice' : kind;
  return [check(`${item.expect} expected`, right, `sent ${sent}`)];
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  parallel: 3,
  turn: answer,
  grade,
  show: (turn) => turnLine(turn),
});
