import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BOT_APPROVAL_REPOSITORY,
  BOT_FORM_REPOSITORY,
  BOT_MESSAGE_REPOSITORY,
  BOT_QUESTION_REPOSITORY,
  BOT_TURN_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotApprovalRepositoryPort } from '../../database/bot-approval.repository.port';
import type { BotFormRepositoryPort } from '../../database/bot-form.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotQuestionRepositoryPort } from '../../database/bot-question.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import {
  channelReplyOf,
  releasedHeldReplies,
  replacesHeld,
  sendsAsItGoes,
  unsentTexts,
  waitingCardNoticeOf,
  withoutHeldMark,
} from '../../domain/channels/bot-channel-turn.policy';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/** How far back a delivery walks the answers held one behind another. */
const HELD_CHAIN_MAX = 5;

/** What the end of an owner's channel turn owes its chat. */
export interface OwnerChannelReply {
  /** Its own answer, the `[replaces]` mark off. */
  text: string;
  /** Whether any text it wrote opened with `[replaces]` (`replacesHeld`). */
  replaces: boolean;
}

/**
 * An answer held back on the owner's channel chat:
 * when the person writes again while their last request is still being worked
 * on, and the running turn never takes what they wrote (it came after its
 * last tool call), that turn's answer is not sent (`held`, decided as the
 * turn ended and stored as its `heldForTurnId`). The next turn,
 * the one their new message opened, is told what was held (`before`) and
 * says with `[replaces]` when its answer replaces it ("South entrance,
 * sorry"). Its delivery then releases what nobody replaced, oldest first,
 * before its own answer (`released`), so an unrelated follow-up never
 * swallows an answer. An explicit reply to an earlier message is no steer
 * (`channelTurn`), so it holds nothing back. What was already sent as the
 * turn went stays sent.
 */
@Injectable()
export class BotHeldReplyResolver {
  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_APPROVAL_REPOSITORY) private readonly approvals: BotApprovalRepositoryPort,
    @Inject(BOT_FORM_REPOSITORY) private readonly forms: BotFormRepositoryPort,
    @Inject(BOT_QUESTION_REPOSITORY) private readonly questions: BotQuestionRepositoryPort,
    private readonly config: ConfigService,
  ) {}

  /** Whether the ended turn's answer waits for the person's next message's turn. */
  held(turn: BotTurnEntity): boolean {
    return sendsAsItGoes(turn) && turn.heldForTurnId !== null;
  }

  /** The answer held for this turn, as the chat would have read it; null when none was. */
  async before(turn: BotTurnEntity): Promise<string | null> {
    if (!sendsAsItGoes(turn)) return null;
    const found = await this.turns.findHeldFor(turn);
    if (found.isNone()) return null;
    const held = found.unwrap();
    if (!sendsAsItGoes(held) || !held.ended) return null;
    return (await this.replyOf(held)).text || null;
  }

  /** The answers this turn's delivery sends before its own, oldest first (`releasedHeldReplies`). */
  async released(turn: BotTurnEntity, replaces: boolean): Promise<string[]> {
    const links: { held: string; replacedByNext: boolean }[] = [];
    let next = turn;
    let replacedByNext = replaces;
    for (let at = 0; at < HELD_CHAIN_MAX && sendsAsItGoes(next); at += 1) {
      const found = await this.turns.findHeldFor(next);
      if (found.isNone()) break;
      const held = found.unwrap();
      if (!sendsAsItGoes(held) || !held.ended) break;
      const reply = await this.replyOf(held);
      links.push({ held: reply.text, replacedByNext });
      next = held;
      replacedByNext = reply.replaces;
    }
    return releasedHeldReplies(links);
  }

  /** What an owner's channel turn's end sends: `channelReplyOf` over what it has not sent yet; empty after a reaction alone. */
  async replyOf(turn: BotTurnEntity): Promise<OwnerChannelReply> {
    const [lines, opening, notice] = await Promise.all([
      this.messages.findTurnLines(turn.organizationId, turn.id),
      this.messages.findOpening(turn.organizationId, turn.id),
      this.notice(turn),
    ]);
    const texts = unsentTexts(lines, sendsAsItGoes(turn));
    const reacted = opening.isSome() && opening.unwrap().botReaction !== null;
    const reply = channelReplyOf(turn, texts.map(withoutHeldMark), notice, reacted);
    const written = lines.filter((line) => line.role === 'assistant').map((line) => line.content);
    return { text: reply, replaces: replacesHeld(written) };
  }

  /** The line that points the chat at the card its turn ended on, approval, form or questions (`waitingCardNoticeOf`). */
  private async notice(turn: BotTurnEntity): Promise<string | null> {
    const [approval, form, questions] = await Promise.all([
      this.approvals.findPending(turn.organizationId, turn.botId),
      this.forms.findPending(turn.organizationId, turn.botId),
      this.questions.findPending(turn.organizationId, turn.botId),
    ]);
    return waitingCardNoticeOf(
      turn,
      {
        approval: approval.isSome() ? approval.unwrap() : null,
        form: form.isSome() ? form.unwrap() : null,
        questions: questions.isSome() ? questions.unwrap() : null,
      },
      this.consoleOrigin,
    );
  }

  private get consoleOrigin(): string {
    return this.config.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
  }
}
