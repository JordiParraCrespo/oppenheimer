#!/usr/bin/env -S pnpm exec tsx
// Is a session's name short, and does it tell the session apart from the
// ones beside it on the same part of the product?
//
// A session is named from its first prompt (`sessionTitleRequest`) and, once
// the agent has answered the second, once more from all of them
// (`conversationTitleRequest`), both in
// `apps/api/src/sessions/domain/naming/session-name.policy.ts` with their words in
// `apps/api/src/sessions/domain/prompts/system/title.md`. A change to those,
// or to `cleanModelTitle`, is what this eval is for.
//
// Each case in `cases.json` is one session: the person's prompts, the
// language they wrote in, what it is about, and the one detail that sets it
// apart from its siblings. A group is four sessions on the same component
// that differ only in that detail, the way they sit together in the sidebar.
// The runner asks the namer for each session's final name through the real
// request, cleans it as the API does, and scores it:
//   fits      the answer, without the prefixes the API strips, is at most 40
//             characters: the row's hard cut was not needed
//   short     at most 5 words and 32 characters, what the prompt asks for
//   lean      no filler word anywhere (fix, add, review, investigate, ... in
//             each language) and no pull request or ticket number
//   detail    a grader says the name carries what sets the case apart from
//             its siblings (`detail`: the least that does, not all it is about)
//   language  a grader says the name is in the person's language, judged by
//             its own words, with technical loanwords (login, token, 2FA) fine
//   tellable  a grader that reads only what the session is about (not the
//             person's words, so it cannot match them) picks its name out of
//             its group's four
// A name passes when every check does; a case passes on a majority of runs.
//
//   pnpm eval:session-title                       every case, 3 runs
//   pnpm eval:session-title --against <git ref>   also the prompt at that ref,
//                                                 on the same cases: it passes
//                                                 only when it beats that ref
//   pnpm eval:session-title --case <id> --runs 5
//   env: SESSION_TITLE_EVAL_MODEL  the namer (default claude-haiku-5-5)
//        SESSION_TITLE_EVAL_GRADER the grader (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API at the production
//        temperature (0); without it, the machine's Claude Code login through
//        the Agent SDK, which samples at its default, so compare over runs
//
// Every name and grade goes to `reports/`, with a digest of each prompt it
// scored.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Check, check } from '@oppenheimer/evals-sdk';
import { arg, evalCommand } from '@oppenheimer/evals-sdk/node';
import * as current from '../../../apps/api/src/sessions/domain/naming/session-name.policy';
import { actualTurn, type Transport, transport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const DOMAIN = 'apps/api/src/sessions/domain';
/** Where the policy is, and where it was before `domain/` had folders. */
const POLICY_PATHS = ['naming/session-name.policy.ts', 'session-name.policy.ts'];
const PROMPTS = 'prompts/prompts.gen.ts';
const PROMPT_TEXT = 'session-prompt-text.policy.ts';
const LANGUAGES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  ca: 'Catalan',
  fr: 'French',
};

const HARD_CHARS = 40;
const SHORT_WORDS = 5;
const SHORT_CHARS = 32;

interface Case {
  id: string;
  group: string;
  lang: string;
  prompts: string[];
  about: string;
  detail: string;
  /** The name the session has now, sent with a conversation's prompts. */
  current?: string;
  /** Whether that name still fits (keep it) or the conversation moved on (replace it). */
  keep?: boolean;
}

type Request = ReturnType<typeof current.sessionTitleRequest>;

interface Policy {
  label: string;
  sessionTitleRequest(prompt: string): Request;
  conversationTitleRequest(
    prompts: readonly string[],
    options?: { current?: string | null },
  ): Request;
  cleanModelTitle(answer: string): string | null;
}

/** Words that never tell two sessions apart, in the eval's languages. */
const FILLER =
  /\b(fix(es|ing)?|add(s|ing)?|help|review(ing)?|investigat\w*|issue|task|bug ?fix|arregl\w*|corregi\w*|revis\w*|investig\w*|afegi\w*|ajout\w*|corrig\w*|revue)\b/iu;
const TICKET = /\b(?:PR|MR)\s*#?\d+|#\d+/i;

/** The policy as it is at a git ref, its files laid out as that commit has them. */
async function policyAt(ref: string): Promise<Policy> {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: ROOT, stdio: 'pipe' }).toString();
  const sha = git('rev-parse', '--short', ref).trim();
  const dir = join(HERE, '.against', sha);
  const has = (path: string) => git('ls-tree', '--name-only', sha, `${DOMAIN}/${path}`) !== '';
  const policy = POLICY_PATHS.find(has);
  if (!policy) throw new Error(`${ref} has no ${POLICY_PATHS[0]}`);
  // The prompt reader came later than the policy; a ref before it has none.
  for (const path of [policy, PROMPTS, ...(has(PROMPT_TEXT) ? [PROMPT_TEXT] : [])]) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), git('show', `${sha}:${DOMAIN}/${path}`));
  }
  const loaded = (await import(join(dir, policy))) as Omit<Policy, 'label'>;
  if (typeof loaded.conversationTitleRequest !== 'function') {
    throw new Error(`${ref} has no conversation rename to compare against`);
  }
  return { label: sha, ...loaded };
}

function requestFor(policy: Policy, each: Case): Request {
  const [first, ...rest] = each.prompts;
  return rest.length === 0
    ? policy.sessionTitleRequest(first ?? '')
    : policy.conversationTitleRequest(each.prompts, { current: each.current ?? null });
}

async function ask(model: Transport, request: Request): Promise<string> {
  const message = request.messages.map((each) => each.content).join('\n\n');
  const turn = await actualTurn(model, {
    system: request.system,
    // Claude Code runs a message that opens with `/` as one of its own
    // commands; the API sends it to the model as it is.
    message: model.engine === 'claude-code' && message.startsWith('/') ? `​${message}` : message,
    tools: [],
    maxTurns: 1,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
  });
  if (turn.stopped) throw new Error(`the model stopped: ${turn.stopped}`);
  return turn.answer;
}

async function yes(grader: Transport, question: string): Promise<boolean> {
  const answer = await ask(grader, {
    system: 'You grade the names of software work sessions. Answer with one word: yes or no.',
    messages: [{ role: 'user', content: question }],
    maxTokens: 8,
    temperature: 0,
  });
  return /^\W*yes\b/i.test(answer);
}

async function pick(grader: Transport, about: string, names: string[]): Promise<number> {
  const listed = names.map((name, index) => `${String.fromCharCode(65 + index)}. ${name}`);
  const answer = await ask(grader, {
    system:
      'A person has several work sessions on the same part of a product, each with a short name. Given what one session is about, say which name is that session. Answer with the letter alone.',
    messages: [
      {
        role: 'user',
        content: `The session is about: ${about}\n\nThe names:\n${listed.join('\n')}`,
      },
    ],
    maxTokens: 4,
    temperature: 0,
  });
  const letter = /^\W*([A-Z])\b/.exec(answer.trim().toUpperCase())?.[1];
  return letter ? letter.charCodeAt(0) - 65 : -1;
}

/** A fixed order per case and run, from a hash of each session's id, so position never gives it away. */
function shuffled(items: Case[], seed: string): Case[] {
  const key = (item: Case) =>
    createHash('sha256').update(`${seed}:${item.id}`).digest().readUInt32BE(0);
  return [...items].sort((a, b) => key(a) - key(b));
}

/** The answer's first line without what `cleanModelTitle` strips, before any cut. */
function uncut(answer: string): string {
  const line =
    answer
      .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
      .split('\n')
      .map((each) => each.trim())
      .find(Boolean) ?? '';
  return line
    .replace(/^(?:title|name)\s*:\s*/i, '')
    .replace(/^(?:\d+[.)]|[-*•])\s+/, '')
    .replace(/^["'`*_]+|["'`*_.]+$/g, '')
    .trim();
}

/**
 * A case with a current name: kept when it still fits, replaced when the
 * conversation moved on. Every other case passes.
 */
function steadyName(each: Case, name: string): boolean {
  if (each.keep === undefined || each.current === undefined) return true;
  const same = name.trim().toLowerCase() === each.current.trim().toLowerCase();
  return each.keep ? same : !same;
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean).length;

function digest(policy: Policy): string {
  const sample = policy.conversationTitleRequest(['a', 'b']).system;
  const first = policy.sessionTitleRequest('a').system;
  return createHash('sha256').update(first).update(sample).digest('hex').slice(0, 12);
}

const { cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as { cases: Case[] };
const namer = transport(process.env.SESSION_TITLE_EVAL_MODEL ?? 'claude-haiku-5-5');
const grader = transport(process.env.SESSION_TITLE_EVAL_GRADER ?? 'claude-sonnet-5-5');

interface Named {
  answer: string;
  name: string;
}
const named = new Map<string, Promise<Named>>();

/** A session's name in one run, asked for once: its own turn and its siblings' grades read the same one. */
function nameOf(each: Case, policy: Policy, run: number): Promise<Named> {
  const key = `${policy.label}:${each.id}:${run}`;
  const asked = named.get(key);
  if (asked) return asked;
  const naming = ask(namer, requestFor(policy, each)).then((answer) => ({
    answer,
    name: policy.cleanModelTitle(answer) ?? '',
  }));
  named.set(key, naming);
  return naming;
}

/** Whether the grader picks the session's own name out of its group's. */
async function toldApart(each: Case, policy: Policy, run: number): Promise<boolean> {
  const siblings = cases.filter((other) => other.group === each.group);
  const order = shuffled(siblings, `${policy.label}:${each.id}:${run}`);
  const names = await Promise.all(order.map((other) => nameOf(other, policy, run)));
  const chosen = await pick(
    grader,
    each.about,
    names.map((other) => other.name),
  );
  return order[chosen] === each;
}

async function grade(
  { answer, name }: Named,
  each: Case,
  policy: Policy,
  run: number,
): Promise<Check[]> {
  const language = LANGUAGES[each.lang] ?? each.lang;
  const [detail, inLanguage, tellable] = await Promise.all([
    yes(
      grader,
      `A session's name: "${name}"\nIt sits beside other sessions on the same part of the product. What sets this one apart from them is: ${each.detail}. Does the name carry that? Other words or another language for it count; naming only the shared part of the product does not.`,
    ),
    yes(
      grader,
      `A session's name: "${name}"\nIs it written in ${language}? Judge by its own words (articles, prepositions, verbs, nouns). Technical terms used as they are in ${language} (login, token, cookie, 2FA, PR, upload) do not count against it. A name wholly in another language is a no.`,
    ),
    toldApart(each, policy, run),
  ]);
  return [
    check('fits', Boolean(name) && uncut(answer).length <= HARD_CHARS),
    check('short', wordsOf(name) <= SHORT_WORDS && name.length <= SHORT_CHARS),
    check('lean', !FILLER.test(name) && !TICKET.test(name)),
    check('detail', detail),
    check('language', inLanguage),
    check('tellable', tellable),
    check('steady', steadyName(each, name)),
  ];
}

async function main(): Promise<void> {
  const against = arg('against');
  const policies: Policy[] = [{ label: 'current', ...current }];
  if (against) policies.push(await policyAt(against));
  await evalCommand({
    dir: HERE,
    about: {
      namer: namer.model,
      grader: grader.model,
      engine: namer.engine,
      prompts: policies.map((policy) => `${policy.label} ${digest(policy)}`).join(' and '),
    },
    cases,
    variants: Object.fromEntries(policies.map((policy) => [policy.label, policy])),
    ...(policies[1] ? { compare: { before: policies[1].label, after: 'current' } } : {}),
    // An endpoint with a low request rate (GLM on Z.ai) takes fewer at once.
    parallel: Number(arg('concurrency') ?? 6),
    turn: nameOf,
    grade,
    show: ({ name }) => name || '(none)',
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 2;
});
