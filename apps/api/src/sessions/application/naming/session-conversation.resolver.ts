import { Inject, Injectable } from '@nestjs/common';
import type { HostId, SessionId, SessionTranscriptEntry } from '@oppenheimer/shared';
import type { SessionCloudChatRepositoryPort } from '../../database/session-cloud-chat.repository.port';
import { hasCloudChat } from '../../domain/cloud/cloud-chat.policy';
import {
  type ConversationMark,
  type PromptsToTitle,
  promptsOf,
  promptsToTitle,
} from '../../domain/naming/session-name.policy';
import { redactEntry } from '../../domain/transcript/session-transcript.policy';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { SESSION_CLOUD_CHAT_REPOSITORY, SESSION_TRANSCRIPT } from '../../sessions.di-tokens';
import type { SessionTranscriptPort } from '../transcript/session-transcript.port';
import { typedEntriesOf } from '../transcript/transcript-entries.factory';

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
 * far it has gone and what the person asks now, and, once that has grown
 * enough to be due, its start when the end does not reach it, for what they
 * set out to do. The prompts are counted on both reads together: a long
 * stretch of tool output at the end can hold none of them.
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
    if (hasCloudChat(session)) return this.readCloud(session, due);
    if (session.place === 'cloud' || session.hostId === null) return null;
    return this.readHost(session.hostId, session.id, due);
  }

  private async readHost(
    hostId: HostId,
    sessionId: SessionId,
    due: ConversationDue,
  ): Promise<ConversationRead | null> {
    const end = await this.transcripts.read(hostId, sessionId, { limit: HOST_TAIL_ENTRIES });
    if (end.kind !== 'page') return null;
    const mark = { extent: end.page.next, conversation: end.page.conversation ?? null };
    if (!due(mark, Number.POSITIVE_INFINITY)) return null;
    const latest = entriesIn(end.page.entries);
    if (end.page.from === 0) return titled(mark, promptsToTitle(promptsOf(latest)), due);

    const start = await this.transcripts.read(hostId, sessionId, {
      limit: HOST_HEAD_ENTRIES,
      from: 'start',
    });
    // A conversation opened between the two reads: the start is another one's.
    if (start.kind !== 'page' || (start.page.conversation ?? null) !== mark.conversation) {
      return null;
    }
    const first = entriesIn(start.page.entries);
    if (!start.page.atEnd && start.page.next < end.page.from) {
      return titled(mark, promptsToTitle(promptsOf(first), promptsOf(latest), { met: false }), due);
    }
    // The reads met, and pages cut by bytes may hold the same entries: an entry
    // is counted once by its id, so two prompts that only read alike are both kept.
    const seen = new Set(first.flatMap((entry) => (entry.id ? [entry.id] : [])));
    const rest = latest.filter((entry) => !entry.id || !seen.has(entry.id));
    return titled(mark, promptsToTitle(promptsOf([...first, ...rest])), due);
  }

  private async readCloud(
    { organizationId, id: sessionId }: WorkSessionEntity,
    due: ConversationDue,
  ): Promise<ConversationRead | null> {
    // One line says how far the copy has gone; the lines are parsed only once
    // it has grown enough to be due.
    const [last] = await this.chat.findLastLines(organizationId, sessionId, 1);
    if (!last) return null;
    const mark = { extent: last.seq + 1, conversation: null };
    if (!due(mark, Number.POSITIVE_INFINITY)) return null;
    const end = await this.chat.findLastLines(organizationId, sessionId, CLOUD_TAIL_LINES);
    const latest = promptsOf(entriesIn(end.map((line) => line.line)));
    const firstSeq = end[0]?.seq ?? 0;
    if (firstSeq === 0) return titled(mark, promptsToTitle(latest), due);

    // Lines are numbered, so the start is cut where the end begins and the two never overlap.
    const start = await this.chat.findLines(organizationId, sessionId, undefined, CLOUD_HEAD_LINES);
    const before = start.filter((line) => line.seq < firstSeq);
    const met = before.length < start.length || start.length < CLOUD_HEAD_LINES;
    const first = promptsOf(entriesIn(before.map((line) => line.line)));
    return titled(mark, promptsToTitle(first, latest, { met }), due);
  }
}

/**
 * The read, once the prompts are counted, when the conversation is due a title
 * by them. Only the prompts found count: an unread stretch between the reads
 * may be all tool output, so it is never taken for one more.
 */
function titled(
  mark: ConversationMark,
  chosen: PromptsToTitle,
  due: ConversationDue,
): ConversationRead | null {
  return due(mark, chosen.prompts.length) ? { mark, ...chosen } : null;
}

/** These transcript lines as entries, redacted, oldest first. */
function entriesIn(lines: readonly string[]): SessionTranscriptEntry[] {
  return typedEntriesOf(lines).map((entry) => redactEntry(entry).entry);
}
