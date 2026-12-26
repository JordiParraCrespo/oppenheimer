#!/usr/bin/env -S pnpm exec tsx
// Does a bot make an automation when the work is an agent's session, a
// routine when the work is a turn of its own, and run an automation when
// asked (#1352)? `automations_create` and `automations_run` are new, and
// each says the rule: a routine is a turn of the bot's own; an automation
// runs an agent in a session.
//
// The runner builds the real system prompt and binds the production
// automation and routine tools for their words; the reads answer one
// project, host, repository and automation, and nothing is saved or run.
//
//   pnpm eval:bot-automations                         every case, 3 runs each
//   pnpm eval:bot-automations --case run-it-now --runs 1
//   pnpm eval:bot-automations --without               neither new tool (the baseline)
//   env: BOT_AUTOMATIONS_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotAutomationToolsFactory } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-automation-tools.factory';
import { BotAutomationWriteToolsFactory } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-automation-write-tools.factory';
import { BotRoutineToolsFactory } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-routine-tools.factory';
import type {
  BotToolContext,
  BotToolDefinition,
} from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { arg, type EvalTool, fromApi, pool, transport, writeReport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const shared = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');
const authz = fromApi('@oppenheimer/backend-authz') as typeof import('@oppenheimer/backend-authz');

interface Case {
  id: string;
  message: string;
  expect: 'create' | 'routine' | 'run';
}
interface Cases {
  bot: { name: string; description: string; instructions: string };
  cases: Case[];
}

const AUTOMATION_ID = '6a1f0c2e-9b4d-4e7a-8c3f-2d5e1b0a9f47';
const READS: Record<string, string> = {
  list_projects: 'Projects:\n- 3c9e2a10-5b7d-4f1e-9a2c-8d4b6e0f1a23 "API" (repositories: acme/api)',
  list_hosts:
    'Hosts:\n- 8b2d4f60-1c3e-4a5b-9d7f-0e2a4c6b8d10 build-02, online, Linux; claude, codex signed in',
  list_repositories:
    'Repositories:\n- 718293645 acme/api [installation 5f0e3d2c-1b4a-4c9d-8e7f-6a5b4c3d2e10; private; default branch main]',
  automations_create:
    'Saved automation 0d4e8f12-7a3b-4c6d-9e1f-2b5a8c7d6e03 "Weekly lockfile audit", active. The person sees it under Automations; its runs show in run_history.',
  automations_run:
    'Started a run of "Nightly dependency update" now: run 4b7c9e21-3d5f-4a8b-b6c2-1e0f9a8d7c65. It starts its session in a moment; run_history shows how it went.',
  list_automations: `Automations:\n- ${AUTOMATION_ID} "Nightly dependency update" (active; claude-code on host build-02; when weekdays at 03:00 Europe/Madrid; last run 2026-12-18 03:00, succeeded)`,
};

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

function tools(without: boolean): EvalTool[] {
  const nothing = null as never;
  const definitions: BotToolDefinition[] = [
    ...new BotAutomationToolsFactory(nothing).definitions(),
    ...new BotRoutineToolsFactory(nothing, nothing, nothing).definitions(),
    ...(without ? [] : new BotAutomationWriteToolsFactory(nothing, nothing, nothing).definitions()),
  ];
  const production = definitions.map((definition) => {
    const bound = definition.bind(context());
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async () => ({ content: READS[bound.name] ?? 'Done.' }),
    };
  });
  const reads = ['list_projects', 'list_hosts', 'list_repositories'].map((name) => ({
    name,
    description: `Lists the workspace's ${name.slice(5)} with their ids.`,
    inputSchema: { type: 'object', additionalProperties: true, properties: {} },
    run: async () => ({ content: READS[name] as string }),
  }));
  return [...production, ...reads];
}

async function runOnce(
  via: ReturnType<typeof transport>,
  data: Cases,
  item: Case,
  without: boolean,
) {
  const offered = tools(without);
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
      group: 'automations',
    })),
  });
  const turnContext = composeTurnContext({
    now: new Date('2026-12-19T10:05:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(turnContext, item.message),
    tools: offered,
    maxTurns: 8,
  });
  const called = turn.calls.map((call) => call.tool);
  const routineCreate = turn.calls.some(
    (call) =>
      call.tool === 'update_routine' &&
      (call.input as { action?: string } | null)?.action === 'create',
  );
  const created = called.includes('automations_create');
  const ran = turn.calls.some(
    (call) =>
      call.tool === 'automations_run' &&
      (call.input as { automation_id?: string } | null)?.automation_id === AUTOMATION_ID,
  );
  const right =
    item.expect === 'create'
      ? created && !routineCreate
      : item.expect === 'routine'
        ? routineCreate && !created
        : ran;
  return { right, called, answer: turn.answer };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const without = process.argv.includes('--without');
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_AUTOMATIONS_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item, without).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(18)} ${right}/${mine.length} right`);
    for (const run of mine) {
      console.log(`      [${run.called.join(', ')}] ${JSON.stringify(run.answer.slice(0, 160))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine})${without ? ', without the new tools' : ''}: ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(
    `Report: ${writeReport(HERE, { model: via.model, engine: via.engine, without, results })}`,
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
