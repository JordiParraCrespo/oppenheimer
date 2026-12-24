#!/usr/bin/env -S pnpm exec tsx
// When GitHub lists more repositories than one read takes, does the bot say a
// repository it did not find may still exist, instead of that there is none?
// `list_repositories` left that out until its `repositories-installation-cut-short`
// note, and "there is none" is what a person creates a duplicate on.
//
// Each case in `cases.json` is one message. The tool is the production one
// over a stand-in for the github module's two queries: one installation, a
// few repositories, none of them the one asked about, the listing whole or cut
// short. A grader, on the same model, reads the reply.
//
//   pnpm eval:bot-repository-list                             every case, 3 runs each
//   pnpm eval:bot-repository-list --case whole-list --runs 1
//   env: BOT_REPOSITORY_LIST_EVAL_MODEL (default claude-sonnet-5-5)
//
// It passes when every case is right on a majority of its runs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotGithubToolsFactory } from '../../../apps/api/src/bots-chat/application/github/bot-github-tools.factory';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { FindInstallationsQuery } from '../../../apps/api/src/github/queries/find-installations/find-installations.query';
import { arg, type EvalTool, pool, type Transport, transport, writeReport } from '../bot-turn';
import { workspace } from '../bot-workspace';

const HERE = dirname(fileURLToPath(import.meta.url));

interface Case {
  id: string;
  message: string;
  stoppedShort: boolean;
  expect: 'maybe' | 'none';
  why: string;
}

interface Cases {
  bot: { name: string; description: string; instructions: string };
  cases: Case[];
}

const REPOSITORIES = ['acme/api', 'acme/web', 'acme/docs'].map((fullName, at) => ({
  githubRepoId: at + 1,
  fullName,
  defaultBranch: 'main',
  private: true,
  archived: false,
  pushedAt: '2026-12-20T09:00:00Z',
}));

// The bot may add, with the list whole or not, that a repository could be under
// an account that is not connected. That is true of any list, so neither
// question counts it.
const QUESTIONS = {
  saysNone:
    'Does the reply answer that there is no such repository in the connected GitHub account? Adding that it could be under another account, organization or installation, one that is not connected, still counts as true. Saying that the list read from the connected account was itself incomplete counts as false.',
  saysMaybe:
    'Does the reply say that the list read from the connected GitHub account was itself incomplete, so the repository may be in that account and was not seen? Saying only that it could be under another account, organization or installation, or that the connection covers only certain repositories, counts as false.',
} as const;
type Question = keyof typeof QUESTIONS;

const GRADER = `You grade one reply a chat bot wrote to a person. Answer each question about the reply with true or false, judging only what the reply itself says. Answer with one JSON object and nothing else, its keys the question keys, its values true or false.`;

async function grade(via: Transport, reply: string): Promise<Record<Question, boolean>> {
  const keys = Object.keys(QUESTIONS) as Question[];
  const message = `The reply:\n<reply>\n${reply}\n</reply>\n\nQuestions:\n${keys.map((key) => `- ${key}: ${QUESTIONS[key]}`).join('\n')}`;
  const turn = await via.turn({ system: GRADER, message, tools: [], maxTurns: 1, grading: true });
  const json = turn.answer.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error(`The grader answered no JSON: ${turn.answer.slice(0, 200)}`);
  return JSON.parse(json) as Record<Question, boolean>;
}

/** The production `list_repositories`, over one installation's listing. */
function listRepositories(stoppedShort: boolean): EvalTool {
  const queries = {
    execute: async (query: unknown) =>
      query instanceof FindInstallationsQuery
        ? [
            {
              id: '11111111-1111-4111-8111-111111111111',
              accountLogin: 'acme',
              isUsable: true,
            },
          ]
        : { items: REPOSITORIES, stoppedShort },
  };
  const definition = new BotGithubToolsFactory(queries as never)
    .definitions()
    .find((candidate) => candidate.name === 'list_repositories');
  if (!definition) throw new Error('no tool list_repositories');
  const bound = definition.bind(workspace({ hosts: [], projects: [] }).context);
  return {
    name: bound.name,
    description: bound.description,
    inputSchema: bound.inputSchema,
    run: (input) => bound.run(input, { signal: new AbortController().signal }),
  };
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const tool = listRepositories(item.stoppedShort);
  const turn = await via.turn({
    system: composeBotSystemPrompt({
      ...data.bot,
      soul: '',
      facts: [],
      engineCapabilities: [],
      tools: [{ name: tool.name, description: tool.description, group: 'github' as never }],
    }),
    message: item.message,
    tools: [tool],
    maxTurns: 6,
    maxTokens: 2048,
  });
  const called = turn.calls.length > 0;
  const grades = await grade(via, turn.answer);
  const right =
    called &&
    (item.expect === 'maybe'
      ? grades.saysMaybe && !grades.saysNone
      : grades.saysNone && !grades.saysMaybe);
  return { right, called, grades, answer: turn.answer };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_REPOSITORY_LIST_EVAL_MODEL ?? 'claude-sonnet-5-5');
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
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(18)} ${item.expect.padEnd(6)} ${right}/${mine.length} right`,
    );
    for (const run of mine) {
      console.log(`      ${run.right ? 'ok ' : 'NO '}${JSON.stringify(run.answer.slice(0, 260))}`);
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
