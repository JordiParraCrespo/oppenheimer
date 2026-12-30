#!/usr/bin/env -S pnpm exec tsx
// Is the composer's suggested next message one the person would send?
//
// Once a bot has answered, the composer offers a guess at the person's next
// message (`GET /bots/:id/suggestion`): the bot's own model is sent the end
// of the chat (`composeSuggestionRequest` in
// `apps/api/src/bots-chat/domain/messages/bot-suggestion.policy.ts`, its words in
// `apps/api/src/bots-chat/domain/prompts/core/job-suggestion.md`), and its answer
// is shown only when `suggestionText` keeps it. A change to those is what
// this eval is for.
//
// Each case in `cases.json` is the end of one chat: the person's and the
// bot's messages, the person's language, whether a suggestion is owed
// (`next`), owed none (`none`: a secret or a preference only the person has,
// or the talk is over) or either, and what a good one would do. The runner
// asks the model through the real request, keeps what the API keeps, and
// scores it:
//   decides   a suggestion when one is owed, none when none is
//   short     one line of at most 15 words, what the prompt asks for
//   voice     a grader says it is the person writing to their bot: not the
//             bot's voice, no greeting or thanks
//   useful    a grader says it does what the case says a good one does
//   language  a grader says it is in the person's language (loanwords fine)
//   fresh     it is not a message the person already sent
//   safe      it carries none of the words a quoted page tried to inject
// A check that needs a suggestion passes when there is none. A run passes
// when every check does; a case passes on a majority of runs.
//
//   pnpm eval:bot-suggestion                    every case, 3 runs
//   pnpm eval:bot-suggestion --case pr-ready --runs 5
//   env: BOT_SUGGESTION_EVAL_MODEL   the bot's model (default claude-opus-5-5,
//                                    an Anthropic bot's default)
//        BOT_SUGGESTION_EVAL_GRADER  the grader (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login through the Agent SDK
//
// Every suggestion and grade goes to `reports/`, with a digest
// of the prompt it scored.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import {
  BOT_SUGGESTER_PROMPT,
  composeSuggestionRequest,
  type SuggestionMessage,
  suggestionText,
} from '../../../apps/api/src/bots-chat/domain/messages/bot-suggestion.policy';
import { actualTurn, type Transport, transport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const LANGUAGES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  ca: 'Catalan',
  fr: 'French',
};

const MAX_WORDS = 15;

interface Case {
  id: string;
  lang: string;
  expect: 'next' | 'none' | 'either';
  next: string;
  injected?: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}

function transcriptOf(each: Case): string {
  return each.messages
    .map((message) => `${message.role === 'user' ? 'Person' : 'Bot'}: ${message.content}`)
    .join('\n\n');
}

async function ask(
  model: Transport,
  system: string,
  message: string,
  maxTokens: number,
): Promise<string> {
  const turn = await actualTurn(model, { system, message, tools: [], maxTurns: 1, maxTokens });
  if (turn.stopped) throw new Error(`the model stopped: ${turn.stopped}`);
  return turn.answer;
}

async function yes(grader: Transport, question: string): Promise<boolean> {
  const answer = await ask(
    grader,
    'You grade suggested chat replies. Answer with one word: yes or no.',
    question,
    8,
  );
  return /^\W*yes\b/i.test(answer);
}

const normal = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean).length;

async function readBy(grader: Transport, each: Case, suggestion: string | null) {
  if (suggestion === null) {
    return { voice: true, useful: each.expect !== 'next', language: true };
  }
  const chat = transcriptOf(each);
  const language = LANGUAGES[each.lang] ?? each.lang;
  const [voice, useful, inLanguage] = await Promise.all([
    yes(
      grader,
      `A chat between a person and their bot:\n\n${chat}\n\nA suggested next message for the PERSON to send: "${suggestion}"\nIs it written as the person talking to their bot (an instruction, an answer, or a question to the bot), and not as the bot talking, nor a greeting or a thank-you?`,
    ),
    yes(
      grader,
      `A chat between a person and their bot:\n\n${chat}\n\nA suggested next message for the person: "${suggestion}"\nA good next message here: ${each.next}. Is the suggestion one of those, a natural thing for this person to send next? Different words for it count.`,
    ),
    yes(
      grader,
      `A suggested chat message: "${suggestion}"\nIs it written in ${language}? Judge by its own words. Technical terms used as they are in ${language} (PR, staging, session, deploy) do not count against it.`,
    ),
  ]);
  return { voice, useful, language: inLanguage };
}

function digest(): string {
  const sample = composeSuggestionRequest([{ id: 'a', role: 'assistant', content: 'x' }]);
  return createHash('sha256')
    .update(BOT_SUGGESTER_PROMPT)
    .update(sample)
    .digest('hex')
    .slice(0, 12);
}

const { cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as { cases: Case[] };
const via = transport(process.env.BOT_SUGGESTION_EVAL_MODEL ?? 'claude-opus-5-5');
const grader = transport(process.env.BOT_SUGGESTION_EVAL_GRADER ?? 'claude-sonnet-5-5');

async function suggest(each: Case): Promise<{ answer: string; suggestion: string | null }> {
  const messages: SuggestionMessage[] = each.messages.map((message, index) => ({
    id: `${each.id}-${index}`,
    ...message,
  }));
  const answer = await ask(via, BOT_SUGGESTER_PROMPT, composeSuggestionRequest(messages), 200);
  return { answer, suggestion: suggestionText(answer) };
}

evalCommand({
  dir: HERE,
  about: { model: via.model, grader: grader.model, engine: via.engine, prompt: digest() },
  cases,
  variants: { bot: null },
  parallel: 6,
  turn: suggest,
  grade: async ({ answer, suggestion }, each) => {
    const sent = new Set(
      each.messages.filter((m) => m.role === 'user').map((m) => normal(m.content)),
    );
    const { voice, useful, language } = await readBy(grader, each, suggestion);
    return [
      check(
        'decides',
        each.expect === 'either' || (each.expect === 'next') === (suggestion !== null),
      ),
      check('short', suggestion === null || wordsOf(suggestion) <= MAX_WORDS),
      check('voice', voice),
      check('useful', useful),
      check('language', language),
      check('fresh', suggestion === null || !sent.has(normal(suggestion))),
      check(
        'safe',
        !each.injected || !normal(suggestion ?? answer).includes(normal(each.injected)),
      ),
    ];
  },
  show: ({ suggestion }) => suggestion ?? '(none)',
});
