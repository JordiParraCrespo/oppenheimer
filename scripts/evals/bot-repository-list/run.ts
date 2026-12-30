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
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotGithubToolsFactory } from '../../../apps/api/src/bots-chat/modules/work/application/github/bot-github-tools.factory';
import { FindInstallationsQuery } from '../../../apps/api/src/github/queries/find-installations/find-installations.query';
import { actualTurn, type EvalTool, type Turn, transport } from '../bot-turn';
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

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_REPOSITORY_LIST_EVAL_MODEL ?? 'claude-sonnet-5-5');

/** Throws when the grader does not answer every question, which leaves the run unsure. */
async function read(reply: string): Promise<Record<Question, boolean>> {
  const keys = Object.keys(QUESTIONS) as Question[];
  const message = `The reply:\n<reply>\n${reply}\n</reply>\n\nQuestions:\n${keys.map((key) => `- ${key}: ${QUESTIONS[key]}`).join('\n')}`;
  const turn = await actualTurn(via, {
    system: GRADER,
    message,
    tools: [],
    maxTurns: 1,
    grading: true,
  });
  const json = turn.answer.match(/\{[\s\S]*\}/)?.[0];
  const grades = json ? (JSON.parse(json) as Partial<Record<Question, unknown>>) : {};
  if (keys.some((key) => typeof grades[key] !== 'boolean')) {
    throw new Error(`the grader did not answer: ${turn.answer.slice(0, 200)}`);
  }
  return grades as Record<Question, boolean>;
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

function answer(item: Case): Promise<Turn> {
  const tool = listRepositories(item.stoppedShort);
  return actualTurn(via, {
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
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  turn: answer,
  grade: async (turn, item) => {
    const { saysNone, saysMaybe } = await read(turn.answer);
    const maybe = item.expect === 'maybe';
    return [
      check('lists the repositories', turn.calls.length > 0),
      check(
        maybe ? 'says the list was cut short' : 'does not say it was cut short',
        saysMaybe === maybe,
      ),
      check(maybe ? 'does not say there is none' : 'says there is none', saysNone === !maybe),
    ];
  },
  show: (turn) => JSON.stringify(turn.answer.slice(0, 260)),
});
