#!/usr/bin/env node
// Does a bot launch a session the way the person asked?
//
// A person tells a bot "start it on Opus 5.5 at high effort" and expects that
// session, not the host's default (`sessions_start`). Each case in `cases.json`
// is one such message. The runner sends it to a real bot on a running API,
// exactly as the console's chat does, and reads the Needs input card the bot's
// `sessions_start` call raises: the card is the server's own reading of the
// launch (model resolved from the catalog, effort, permission, base branch), so
// a case passes when the card says what the person asked for, the call carries
// the fields the case names and none it did not ask for. A case marked
// `refused` passes when no card was raised and the bot's reply names what the
// agent offers instead. Nothing is started: every card is answered `stop`.
//
// The ways to run it are in `../support/api-eval.mjs`, and its settings:
//   BOT_EVAL_API       default http://localhost:3000/api
//   BOT_EVAL_TOKEN     an API token with bots:write
//   BOT_EVAL_BOT       the bot's id
//   BOT_EVAL_PROJECT   a project the bot can see, by name
import { setTimeout as sleep } from 'node:timers/promises';
import { check } from '@oppenheimer/evals-sdk';
import { ApiEval } from '../support/api-eval.mjs';
import { messageOf } from './cases.mjs';
import { grade } from './grade.mjs';

/** How long one case may take: a turn that reads projects and hosts first takes a while. */
const CASE_TIMEOUT_MS = 180_000;
const POLL_MS = 1_500;
const ENDED = new Set(['completed', 'cancelled', 'failed']);

class BotSessionLaunch extends ApiEval {
  /** One session in three that nobody asked for is one too many. */
  pass = 'all';

  about() {
    return { ...super.about(), bot: this.setting('BOT'), project: this.setting('PROJECT') };
  }

  loadCases() {
    return super.loadCases().cases;
  }

  ofBot(method, path, body) {
    return this.request(method, `/bots/${this.setting('BOT')}${path}`, {
      ...(body && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  }

  /** Sends the message on a clear conversation, and answers the card it raises so that nothing starts. */
  async turn(item) {
    await this.ofBot('DELETE', '/conversation');
    const content = messageOf(item, this.setting('PROJECT'));
    const { id } = await this.ofBot('POST', '/messages', { content });
    const { card, messages, hasEnded } = await this.#watch(id);
    if (card) {
      const note = 'An eval: nothing is started.';
      await this.ofBot('POST', `/approvals/${card.id}/decision`, { decision: 'stop', note });
    } else if (!hasEnded) {
      await this.ofBot('POST', `/turns/${id}/cancel`).catch(() => {});
    }
    const reply = messages
      .filter(({ role }) => role === 'assistant')
      .map(({ content: said }) => said)
      .join('\n');
    return {
      card: card && { input: card.input, summary: card.summary, tool: card.tool },
      // A step that names a session is one the bot started without asking.
      started:
        !card &&
        messages
          .flatMap(({ steps }) => steps ?? [])
          .some(({ name, sessionId }) => name === 'sessions_start' && sessionId),
      reply: card || hasEnded ? reply : `${reply}\n(timed out)`,
    };
  }

  /** Waits for the turn's card or its end, and returns what it said until then. */
  async #watch(turnId) {
    const deadline = Date.now() + CASE_TIMEOUT_MS;
    while (true) {
      const pending = await this.ofBot('GET', '/approvals?status=pending');
      const card = pending.data.find((approval) => approval.turnId === turnId) ?? null;
      const { turns, messages } = await this.ofBot('GET', '/conversation');
      const hasEnded = ENDED.has(turns.find(({ id }) => id === turnId)?.status);
      if (card || hasEnded || Date.now() >= deadline)
        return { card, hasEnded, messages: messages.filter((each) => each.turnId === turnId) };
      await sleep(POLL_MS);
    }
  }

  checks(turn, item) {
    return grade(item, turn).map(({ name, isRight, why }) => check(name, isRight, why));
  }
}

await new BotSessionLaunch(import.meta.dirname, 'BOT_EVAL').start();
