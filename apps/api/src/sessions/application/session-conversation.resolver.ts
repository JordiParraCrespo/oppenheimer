import { Inject, Injectable } from '@nestjs/common';
import type { SessionCloudChatRepositoryPort } from '../database/session-cloud-chat.repository.port';
import { hasCloudChat } from '../domain/cloud-chat.policy';
import {
  type ConversationMark,
  type PromptsToTitle,
  promptsOf,
  promptsToTitle,
} from '../domain/session-name.policy';
import { redactEntry } from '../domain/session-transcript.policy';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import { SessionTranscriptMapper } from '../session-transcript.mapper';
import { SESSION_CLOUD_CHAT_REPOSITORY, SESSION_TRANSCRIPT } from '../sessions.di-tokens';
import type { SessionTranscriptPort } from './session-transcript.port';

/** What the namer read of a conversation: how far it had gone, and the prompts to title it from. */
export interface ConversationRead extends PromptsToTitle {
  mark: ConversationMark;
}

/**
 * Whether the conversation is due a title: its mark, and how many of the
 * person's prompts it has at least (`Infinity` while they are not counted yet,
 * to ask only whether it has grown enough to read further).
 */
export type ConversationDue = (mark: ConversationMark, prompts: number) => boolean;

/**
 * How much of a host's transcript is read from its end and from its start.
 * Every tool call and result is an entry of its own, so the end's hundred
 * usually hold the last few prompts; the start's forty hold the first two.
 */
const HOST_TAIL_ENTRIES = 100;
const HOST_HEAD_ENTRIES = 40;
/** The same for a cloud session's copy, which is read from the database. */
const CLOUD_TAIL_LINES = 200;
const CLOUD_HEAD_LINES = 100;

/**
 * Reads a session's conversation for the namer: its end first, which says how
 * far it has gone and what the person asks now, and its start only when the
 * caller finds the end worth it, for what they set out to do.
 *
 * A session on a host is read from the host (its runner reads the agent's
 * transcript); a Claude Code cloud session from the copy its hook or the
 * browser extension sent here. Both are Claude Code's transcript lines, and
 * only the person's prompts are taken from them, redacted. Any other session,
 * or a host that does not answer, is `null`: nothing to title it by.
 */
@Injectable()
export class SessionConversationResolver {
  constructor(
    @Inject(SESSION_TRANSCRIPT)
    private readonly transcripts: SessionTranscriptPort,
    @Inject(SESSION_CLOUD_CHAT_REPOSITORY)
    private readonly chat: SessionCloudChatRepositoryPort,
  ) {}

  /** Whether this session's conversation is one {@link read} can read. */
  readable(session: WorkSessionEntity): boolean {
    return hasCloudChat(session) || (session.place !== 'cloud' && session.hostId !== null);
  }

  async read(session: WorkSessionEntity, due: ConversationDue): Promise<ConversationRead | null> {
    if (hasCloudChat(session)) return this.readCloud(session.id, due);
    if (session.place === 'cloud' || session.hostId === null) return null;
    return this.readHost(session.hostId, session.id, due);
  }

  private async readHost(
    hostId: string,
    sessionId: string,
    due: ConversationDue,
  ): Promise<ConversationRead | null> {
    const end = await this.transcripts.read(hostId, sessionId, { limit: HOST_TAIL_ENTRIES });
    if (end.kind !== 'page') return null;
    const mark = { extent: end.page.next, conversation: end.page.conversation ?? null };
    if (!due(mark, Number.POSITIVE_INFINITY)) return null;
    const latest = promptsIn(end.page.entries);
    // A conversation usually opens with a prompt, so one that started before
    // this page likely has one more than the page shows; the count is made
    // again once its start is read.
    const earlier = end.page.from > 0;
    if (!due(mark, latest.length + (earlier ? 1 : 0))) return null;
    if (!earlier) return { mark, ...promptsToTitle(latest) };

    const start = await this.transcripts.read(hostId, sessionId, {
      limit: HOST_HEAD_ENTRIES,
      from: 'start',
    });
    // A conversation opened between the two reads: the start is another one's.
    if (start.kind !== 'page' || (start.page.conversation ?? null) !== mark.conversation) {
      return null;
    }
    const met = start.page.atEnd || start.page.next >= end.page.from;
    const chosen = promptsToTitle(promptsIn(start.page.entries), latest, { met, overlap: true });
    return due(mark, counted(chosen)) ? { mark, ...chosen } : null;
  }

  private async readCloud(
    sessionId: string,
    due: ConversationDue,
  ): Promise<ConversationRead | null> {
    // One line says how far the copy has gone; the lines are parsed only once
    // it has grown enough to be due.
    const [last] = await this.chat.findLastLines(sessionId, 1);
    if (!last) return null;
    const mark = { extent: last.seq + 1, conversation: null };
    if (!due(mark, Number.POSITIVE_INFINITY)) return null;
    const end = await this.chat.findLastLines(sessionId, CLOUD_TAIL_LINES);
    const latest = promptsIn(end.map((line) => line.line));
    const firstSeq = end[0]?.seq ?? 0;
    const earlier = firstSeq > 0;
    if (!due(mark, latest.length + (earlier ? 1 : 0))) return null;
    if (!earlier) return { mark, ...promptsToTitle(latest) };

    const start = await this.chat.findLines(sessionId, undefined, CLOUD_HEAD_LINES);
    const before = start.filter((line) => line.seq < firstSeq);
    const met = before.length < start.length || start.length < CLOUD_HEAD_LINES;
    const chosen = promptsToTitle(promptsIn(before.map((line) => line.line)), latest, { met });
    return due(mark, counted(chosen)) ? { mark, ...chosen } : null;
  }
}

/** How many prompts the conversation has at least, from what was chosen of it. */
function counted(chosen: PromptsToTitle): number {
  // With a gap, some were left out between: at least one.
  return chosen.prompts.length + (chosen.gapAfter === null ? 0 : 1);
}

/** The person's prompts among these transcript lines, redacted, oldest first. */
function promptsIn(lines: readonly string[]): string[] {
  return promptsOf(
    SessionTranscriptMapper.toTypedEntries(lines).map((entry) => redactEntry(entry).entry),
  );
}
