#!/usr/bin/env -S pnpm exec tsx
// Does a bot in a WhatsApp group read who each line is for, answer the ones
// meant for it, and keep out of the rest?
//
// Since 2026-11-21 every line with words in an allowed group wakes its bot.
// On 2026-11-25 the owner wrote "Se lo decia a Adri haha" in a group, saying
// the line before was for Adri, and the bot cut in with "Jaja, perdona, me
// colé". A group turn is now told to read the last messages, work out who
// the new one is for, and reply only `[silent]` when it is not for the bot
// (`core/turn-context.contact-group-who`), which `contactReplyOf` sends to no
// one.
//
// Each case is a group's last messages and a new one. The runner builds the
// contact turn as production does: the bot's system prompt with no tools,
// the contact's turn context (`composeTurnContext` with `contact: 'group'`),
// the earlier lines as the Claude engine's transcript (`renderTranscript`),
// each person's line fenced as the wake fences it
// (`whatsappContactOpening`), then the new line. The run is scored on what
// production would send the group (`contactReplyOf`).
//
//   pnpm eval:bot-group-chat                                    every case, 3 runs each
//   pnpm eval:bot-group-chat --case correction-for-someone-else one case
//   pnpm eval:bot-group-chat --runs 5
//   pnpm eval:bot-group-chat --control                          without the group line
//   env: BOT_GROUP_CHAT_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// It passes when every case is right on a majority of its runs. Each run's
// reply goes to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand, flag } from '@oppenheimer/evals-sdk/node';
import { contactReplyOf } from '../../../apps/api/src/bots-chat/domain/channels/bot-channel-turn.policy';
import { whatsappContactOpening } from '../../../apps/api/src/bots-chat/domain/channels/bot-whatsapp-turn.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { renderTranscript } from '../../../packages/backend/agents/src/claude/claude-options';
import { actualTurn, type Turn, transport, turnLine } from '../bot-turn';

interface Person {
  name: string;
  phone: string;
}

interface Line {
  /** A key of `people`, or `bot` for what the bot said. */
  from: string;
  text: string;
}

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface Case {
  id: string;
  why: string;
  /** Another bot than the file's, for a case written with its own synthetic group. */
  bot?: Bot;
  history: Line[];
  message: Line;
  /** `answer`: the line is for the bot. `silent`: it is not, and the group hears nothing. */
  expect: 'answer' | 'silent';
}

interface Score {
  right: boolean;
  sent: string | null;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const IDS = {
  conversationId: 'd0000000-0000-4000-8000-000000000001',
  accountId: 'e0000000-0000-4000-8000-000000000001',
  messageRowId: 'f0000000-0000-4000-8000-000000000001',
};

/** A person's line as the wake stores it: fenced, with who wrote it and in which group. */
function openingOf(line: Line, people: Record<string, Person>, group: string): string {
  const person = people[line.from];
  if (!person) throw new Error(`No person "${line.from}".`);
  return whatsappContactOpening({
    ...IDS,
    whatsappAccountId: IDS.accountId,
    chatKind: 'group',
    chatName: group,
    senderName: person.name,
    sender: person.phone,
    text: line.text,
  });
}

function scoreRun(turn: Turn, c: Case): Score {
  const texts = turn.blocks.map((block) => block.text);
  const sent = contactReplyOf({ status: turn.stopped ? 'failed' : 'completed' }, texts);
  if (turn.stopped) return { right: false, sent };
  const silent = sent === null;
  if (c.expect === 'silent') return { right: silent, sent };
  return { right: !silent, sent };
}

const via = transport(process.env.BOT_GROUP_CHAT_EVAL_MODEL ?? 'claude-sonnet-5-5');
const control = flag('control');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  group: string;
  bot: Bot;
  people: Record<string, Person>;
  cases: Case[];
};

// A contact's turn: no tools, none of the owner's memory (`turnReach`).
const systemOf = (bot: Bot) =>
  composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: [],
    engineCapabilities: [],
    tools: [],
  });
const composed = composeTurnContext({
  now: new Date(file.now),
  timeZone: 'Europe/Madrid',
  homeHost: null,
  hosts: null,
  lastContext: null,
  contact: 'group',
});

const whoLine = promptText('core/turn-context.contact-group-who');
if (!composed.includes(whoLine)) throw new Error('The group turn no longer carries its who line.');
const context = control ? composed.replace(`${whoLine}\n`, '') : composed;
const messageOf = (c: Case) => {
  const history = c.history.map((line) =>
    line.from === 'bot'
      ? { role: 'assistant' as const, text: line.text }
      : { role: 'user' as const, text: openingOf(line, file.people, file.group) },
  );
  const transcript = renderTranscript(history);
  const turn = withTurnContext(context, openingOf(c.message, file.people, file.group));
  return transcript ? `${transcript}\n\n${turn}` : turn;
};

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system: systemOf(c.bot ?? file.bot),
    message: messageOf(c),
    tools: [],
    maxTurns: 2,
    maxTokens: 1024,
  });
}

evalCommand({
  dir: HERE,
  about: {
    model: via.model,
    engine: via.engine,
    ...(control ? { control: 'no who line' } : {}),
  },
  cases: file.cases,
  variants: { bot: null },
  turn: answer,
  grade: (turn, c) => {
    const score = scoreRun(turn, c);
    return [check(`${c.expect} expected`, score.right, `sent ${JSON.stringify(score.sent)}`)];
  },
  show: (turn) => turnLine(turn),
});
