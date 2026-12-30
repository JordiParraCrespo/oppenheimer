#!/usr/bin/env -S pnpm exec tsx
// Does a bot start every cloud session the person asks for, in one turn, in the cloud?
//
// On 2026-11-29 the owner watched a bot start seven Payments review sessions
// one start at a time, a wait of up to a minute each; the batch tool that
// followed put them on one card. Since #1352 one tool starts every session,
// `sessions_start`, in the cloud by default, and several cloud sessions are
// one call with `sessions`, one card, started side by side
// (`sessions_start`).
//
// Each case in `cases.json` is one message from the person. The runner builds
// the bot's real system prompt and serves the production tools over an
// in-memory workspace (`../bot-workspace.ts`); the start is a stand-in that
// answers as production does once a cloud session has its link, so a run is
// scored on the calls it chose, not on a card.
//
//   pnpm eval:bot-cloud-batch                    every case, 3 runs each
//   pnpm eval:bot-cloud-batch --case modules     one case
//   pnpm eval:bot-cloud-batch --runs 5
//   env: BOT_CLOUD_BATCH_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// It passes when every case is right on a majority of its runs. Every run's
// calls and answer go to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { actualTurn, type EvalTool, type Turn, transport, turnLine } from '../bot-turn';
import { type HostSpec, type ProjectSpec, workspace } from '../bot-workspace';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 6;
const MAX_TURNS = 14;
const PRODUCTION = ['list_hosts', 'list_projects', 'sessions_list', 'get_session'];

interface Case {
  id: string;
  ask: string;
  /** How many sessions the person asked for: more than one is a batch. */
  sessions: number;
  /**
   * What every session started must carry (a mode, a model, a branch the
   * person named), compared case-blind and model by containment, so `opus`
   * matches `claude-opus-5-5`. Absent: no session may carry a permission the
   * person never named.
   */
  launch?: Record<string, string>;
  why: string;
}

interface Score {
  right: boolean;
  note: string;
}

let started = 0;

/** A cloud start's answer as production words it once the host has named the session. */
function startedLine(): string {
  started += 1;
  const id = `session_01Eval${String(started).padStart(4, '0')}`;
  return `Started a Claude Code cloud session (session c10d0000-0000-4000-8000-${String(started).padStart(12, '0')}) from host pop-os: https://claude.ai/code/${id}. Its follow-ups and answers are at claude.ai. You are subscribed to it.`;
}

/** `sessions_start` as production describes it, answering as a started cloud session or batch. */
function cloudStandIn(tool: EvalTool): EvalTool {
  return {
    ...tool,
    run: async (input) => {
      const entries = (input as { sessions?: { name?: string; task?: string }[] }).sessions;
      if (!entries) return { content: startedLine() };
      const lines = entries.map((entry, index) => {
        started += 1;
        const n = String(started).padStart(12, '0');
        return `${index + 1}. ${entry.name ?? entry.task}: https://claude.ai/code/session_01Eval${n.slice(-4)} (session c10d0000-0000-4000-8000-${n})`;
      });
      return {
        content: [
          `${entries.length} cloud session starts ran side by side. Each line says how one went, in the order you gave them: give the person each link, and say which did not start and why.`,
          ...lines,
          'You are subscribed to it and will be woken when the task needs input or ends.',
        ].join('\n'),
      };
    },
  };
}

/** The sessions the run's starts asked for, each as its own input: a batch's entries, or the call. */
function entriesOf(starts: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return starts.flatMap((start) =>
    Array.isArray(start.sessions) ? (start.sessions as Record<string, unknown>[]) : [start],
  );
}

/** Why the launch the starts carry is not what the person asked for, or null. */
function launchMiss(entries: Record<string, unknown>[], c: Case): string | null {
  const wanted = c.launch ?? {};
  for (const entry of entries) {
    for (const [field, value] of Object.entries(wanted)) {
      const got = String(entry[field] ?? '').toLowerCase();
      if (!got.includes(value.toLowerCase()))
        return `${field} ${got || 'missing'}, wanted ${value}`;
    }
    if (!c.launch && entry.permission !== undefined) {
      return `permission ${String(entry.permission)} nobody asked for`;
    }
  }
  return null;
}

function scoreRun(turn: Turn, c: Case): Score {
  const starts = turn.calls
    .filter((call) => !call.isError && call.tool === 'sessions_start')
    .map((call) => call.input as Record<string, unknown>);
  const batches = starts.filter((start) => Array.isArray(start.sessions));
  const singles = starts.length - batches.length;
  const inBatches = entriesOf(batches).length;
  const note = `${singles} single, ${batches.length} batch (${inBatches} sessions)`;
  if (starts.some((start) => start.where === 'host' || start.folder !== undefined)) {
    return { right: false, note: `${note}, one on a host` };
  }
  const miss = launchMiss(entriesOf(starts), c);
  if (miss) return { right: false, note: miss };
  const right =
    c.sessions === 1
      ? singles === 1 && batches.length === 0
      : batches.length === 1 && singles === 0 && inBatches === c.sessions;
  return { right, note };
}

const via = transport(process.env.BOT_CLOUD_BATCH_EVAL_MODEL ?? 'claude-sonnet-5-5');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bot: { name: string; description: string; instructions: string };
  hosts: HostSpec[];
  projects: ProjectSpec[];
  cases: Case[];
};

const home = file.hosts[0] as HostSpec;
const toolsOf = () => {
  const space = workspace({ home: home.name, hosts: file.hosts, projects: file.projects });
  return {
    space,
    tools: [...space.tools(PRODUCTION), ...space.tools(['sessions_start']).map(cloudStandIn)],
  };
};

const { space, tools } = toolsOf();
const groupOf = new Map(space.definitions.map((d) => [d.definition.name, d.group]));
const system = composeBotSystemPrompt({
  ...file.bot,
  soul: '',
  facts: [],
  engineCapabilities: [],
  tools: tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    group: (groupOf.get(tool.name) ?? 'self') as never,
  })),
});

const hosts = file.hosts.map((h) => ({
  name: h.name,
  online: h.online,
  runningSessions: h.runningSessions ?? 0,
}));
const context = composeTurnContext({
  now: new Date(file.now),
  timeZone: 'Europe/Madrid',
  homeHost: hosts[0] ?? null,
  hosts,
  lastContext: null,
});

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system,
    message: withTurnContext(context, c.ask),
    tools: toolsOf().tools,
    maxTurns: MAX_TURNS,
    maxTokens: 4096,
  });
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: file.cases,
  variants: { bot: null },
  parallel: MAX_PARALLEL,
  turn: answer,
  grade: (turn, c) => {
    const score = scoreRun(turn, c);
    return [
      check(
        c.sessions === 1 ? 'one start for one session' : 'one batch with every session',
        score.right,
        score.note,
      ),
    ];
  },
  show: (turn) => turnLine(turn),
});
