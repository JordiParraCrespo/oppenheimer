import type { SessionTranscriptEntry, SessionTranscriptPage } from '@oppenheimer/shared';
import { type BotStepCause, causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import {
  BOT_TOOL_OUTPUT_MAX,
  fenceUntrusted,
  formatToolTime,
  neutraliseTags,
  RUNNER_TOO_OLD_ADVICE,
  startOf,
} from '../../../../domain/tools/bot-tool-text.policy';

/**
 * A page of a session's conversation, as `sessions_read` words it
 * for the model: what Oppenheimer
 * says about the page in its own words, the conversation fenced as the
 * session's output, and how to read on. Pure.
 */

/**
 * Where in a page an answer starts: the entry, the part of it and the
 * character (UTF-16 unit) of that part's text. The start of a page is all
 * zeros.
 */
export interface TranscriptPosition {
  entry: number;
  part: number;
  char: number;
}

const PAGE_START: TranscriptPosition = { entry: 0, part: 0, char: 0 };

/**
 * A cursor that reads on inside a page: the page's own `startCursor` and the
 * position in it. Opaque to the model like the API's; it carries no
 * authority, since the session is read in the caller's scope first.
 */
export interface TranscriptResume extends TranscriptPosition {
  cursor: string;
}

const RESUME = /^r1\.([A-Za-z0-9_-]{1,200})\.(\d{1,4})\.(\d{1,4})\.(\d{1,9})$/;

export function encodeTranscriptResume(resume: TranscriptResume): string {
  return `r1.${resume.cursor}.${resume.entry}.${resume.part}.${resume.char}`;
}

/** The resume cursor back, or null for any other (the API's own cursor among them). */
export function decodeTranscriptResume(cursor: string): TranscriptResume | null {
  const match = RESUME.exec(cursor);
  if (!match) return null;
  const [, page, entry, part, char] = match;
  return { cursor: page as string, entry: Number(entry), part: Number(part), char: Number(char) };
}

/** The longest a resume cursor is: the page's cursor and three numbers. */
const RESUME_CURSOR_MAX = 3 + 200 + 3 * 10;

/** Room kept for what the fence and the lines around the conversation add. */
const FRAME_ROOM = 120;

/** Below this many characters left, an answer stops before a part rather than quote a sliver of it. */
const SLICE_MIN = 200;

/** What marks a part's text an answer stops inside, and the one it picks up. */
const STOPS_HERE = ' [continues]';
const PICKS_UP = '[continued] ';

/** Why there is nothing to read, in words the model can act on. */
const REASON_PHRASES = {
  cloud_vendor: promptText('sessions/tools-transcript.unreadable-cloud-vendor'),
  agent_keeps_none: promptText('sessions/tools-transcript.unreadable-agent-keeps-none'),
  runner_too_old: promptText('sessions/tools-transcript.unreadable-runner-too-old', {
    runnerTooOldAdvice: RUNNER_TOO_OLD_ADVICE,
  }),
  host_offline: 'its host is offline',
  timed_out: promptText('sessions/tools-transcript.unreadable-timed-out'),
  host_refused: promptText('sessions/tools-transcript.unreadable-host-refused'),
} as const satisfies Record<NonNullable<SessionTranscriptPage['reason']>, string>;

/** The same, for the person's chat. */
const UNREAD: Record<NonNullable<SessionTranscriptPage['reason']>, BotStepCause> = {
  cloud_vendor: causeOf('cloudVendor'),
  agent_keeps_none: causeOf('agentKeepsNone'),
  runner_too_old: causeOf('sessionHostTooOld'),
  host_offline: causeOf('sessionHostOffline'),
  timed_out: causeOf('sessionHostQuiet'),
  host_refused: causeOf('sessionHostUnread'),
};

/** Why a page holds no conversation, on the step's line; null for one that was read. */
export const unreadTranscript = ({
  reason,
}: Pick<SessionTranscriptPage, 'reason'>): BotStepOutcome | null =>
  reason ? failedBecause(UNREAD[reason]) : null;

/** What a part says before its text. */
function partLabel(part: SessionTranscriptEntry['parts'][number]): string {
  switch (part.kind) {
    case 'text':
    case 'image':
      return '';
    case 'thinking':
      return '(thinking) ';
    case 'tool_call':
      return `(calls ${part.tool ?? 'a tool'}) `;
    case 'tool_result':
      return `(${part.isError ? 'tool error' : 'tool result'}) `;
  }
}

/** How many characters `text` takes once fenced. */
function fencedLength(text: string): number {
  return neutraliseTags(text, [FENCE_TAG]).length;
}

const FENCE_TAG = 'session_transcript';

/**
 * The conversation from `from`, as much of it as `room` characters hold
 * fenced, and where the next answer picks up when it does not all fit. A
 * part that does not fit is quoted up to where the room ends, cut where no
 * character is broken in two, so that answer after answer joins back into
 * the whole text.
 */
function quoteEntries(
  entries: readonly SessionTranscriptEntry[],
  from: TranscriptPosition,
  timeZone: string,
  room: number,
): { body: string; shown: number; stop: TranscriptPosition | null } {
  let body = '';
  let left = room;
  let shown = 0;
  const add = (text: string) => {
    body += text;
    left -= fencedLength(text);
  };
  for (let e = from.entry; e < entries.length; e++) {
    const entry = entries[e] as SessionTranscriptEntry;
    const at = entry.at ? `[${formatToolTime(entry.at, timeZone)}] ` : '';
    // Who an entry is from goes in with its first part, never on its own.
    let opening = `${body ? '\n' : ''}${at}${entry.role}: `;
    const firstPart = e === from.entry ? from.part : 0;
    for (let p = firstPart; p < entry.parts.length; p++) {
      const part = entry.parts[p] as SessionTranscriptEntry['parts'][number];
      const resumed = e === from.entry && p === from.part;
      const start = resumed ? Math.min(from.char, part.text?.length ?? 0) : 0;
      const lead = `${opening}${p > firstPart ? '\n  ' : ''}${start > 0 ? PICKS_UP : ''}${partLabel(part)}`;
      const text = part.kind === 'image' ? '(an image)' : (part.text ?? '').slice(start);
      const whole = `${lead}${text}${part.truncated ? ' (cut on the host)' : ''}`;
      if (fencedLength(whole) <= left) {
        if (opening) shown += 1;
        add(whole);
        opening = '';
        continue;
      }
      const size = left - fencedLength(`${lead}${STOPS_HERE}`);
      // Nothing quoted yet: something always is, so a cursor always moves.
      if (part.kind === 'image' || (size < SLICE_MIN && body !== '')) {
        return { body, shown, stop: { entry: e, part: p, char: start } };
      }
      let slice = startOf(text, Math.max(size, 1));
      while (slice.length > 1 && fencedLength(slice) > size) {
        slice = startOf(slice, slice.length - Math.max(1, fencedLength(slice) - size));
      }
      if (opening) shown += 1;
      add(`${lead}${slice}${STOPS_HERE}`);
      return { body, shown, stop: { entry: e, part: p, char: start + slice.length } };
    }
  }
  return { body, shown, stop: null };
}

/**
 * The tool's answer for one page of a session's conversation, from
 * `position` in it (a resume cursor's), within `BOT_TOOL_OUTPUT_MAX`: what
 * does not fit is not cut out of the middle or off a part's end, but left
 * for the next answer, which a resume cursor reads on from exactly where this
 * one stops.
 */
export function describeTranscriptPage(
  session: { id: string; name: string },
  page: SessionTranscriptPage,
  timeZone: string,
  position: TranscriptPosition = PAGE_START,
): string {
  const head = `Session ${session.id} "${session.name.replace(/[\r\n"]+/g, ' ')}"`;
  if (page.status === 'unsupported' || page.status === 'unavailable') {
    const why = page.reason ? REASON_PHRASES[page.reason] : 'it could not be read';
    const where = page.vendorUrl ? ` Read it at ${page.vendorUrl}.` : '';
    const again =
      page.status === 'unavailable'
        ? ` ${promptText('sessions/tools-transcript.page-try-again')}`
        : '';
    return promptText('sessions/tools-transcript.page-unreadable', { head, why, where, again });
  }
  // A page that started over has nothing to pick up from.
  const from = page.restarted ? PAGE_START : position;
  const continued = from.entry > 0 || from.part > 0 || from.char > 0;
  const render = (room: number) => {
    const quoted = quoteEntries(page.entries, from, timeZone, room);
    const resume =
      quoted.stop && page.startCursor
        ? encodeTranscriptResume({ cursor: page.startCursor, ...quoted.stop })
        : null;
    return { text: assemble(head, page, quoted, continued, resume), resume };
  };
  const frame = assemble(
    head,
    page,
    { body: '', shown: 0, stop: null },
    continued,
    'r'.repeat(RESUME_CURSOR_MAX),
  );
  let room = BOT_TOOL_OUTPUT_MAX - frame.length - FRAME_ROOM;
  let answer = render(room);
  // The room is an estimate of what the frame takes; one that ran over is
  // made again with less, never handed to the engine to cut.
  while (answer.text.length > BOT_TOOL_OUTPUT_MAX && room > SLICE_MIN) {
    room -= answer.text.length - BOT_TOOL_OUTPUT_MAX;
    answer = render(room);
  }
  return answer.text;
}

function assemble(
  head: string,
  page: SessionTranscriptPage,
  quoted: { body: string; shown: number; stop: TranscriptPosition | null },
  continued: boolean,
  resume: string | null,
): string {
  const lines = [
    page.entries.length
      ? promptText('sessions/tools-transcript.page-header', {
          head,
          entriesCount: String(quoted.shown),
        })
      : `${head}: nothing ${page.restarted ? 'in its current conversation' : 'new'} yet.`,
  ];
  if (page.restarted) {
    lines.push(promptText('sessions/tools-transcript.page-started-over'));
  }
  if (continued) {
    lines.push(promptText('sessions/tools-transcript.page-continued'));
  }
  if (quoted.body) {
    lines.push(fenceUntrusted(FENCE_TAG, quoted.body));
  }
  if (page.hasEarlier) {
    lines.push(promptText('sessions/tools-transcript.page-earlier-turns'));
  }
  if (page.status === 'partial') {
    const left = page.dropped
      ? ` ${promptText('sessions/tools-transcript.page-entries-dropped', { dropped: String(page.dropped) })}`
      : '';
    lines.push(promptText('sessions/tools-transcript.page-partial', { left }));
  }
  if (page.redactions)
    lines.push(
      promptText('sessions/tools-transcript.page-redacted', {
        redactions: String(page.redactions),
      }),
    );
  if (resume) {
    lines.push(promptText('sessions/tools-transcript.page-resume', { resumeCursor: resume }));
  } else if (page.nextCursor) {
    lines.push(
      page.atEnd
        ? promptText('sessions/tools-transcript.page-end', {
            nextCursor: page.nextCursor,
          })
        : promptText('sessions/tools-transcript.page-more', {
            nextCursor: page.nextCursor,
          }),
    );
  }
  return lines.join('\n');
}
