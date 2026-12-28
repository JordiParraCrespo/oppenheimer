import type {
  SessionTranscriptEntry,
  SessionTranscriptPage,
  SessionTranscriptPart,
  SessionTranscriptReason,
  SessionTranscriptRole,
  SessionTranscriptStatus,
} from '@oppenheimer/shared';
import type { HostTranscriptPage } from './application/transcript/session-transcript.port';

type Loose = Record<string, unknown>;

function recordOf(value: unknown): Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Loose)
    : {};
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** A timestamp the transcript carried, if it is one; never a guess. */
function timeOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/**
 * A session's conversation as the runner sends it, in the shape a reader
 * outside the console gets (`SessionTranscriptEntry`). The runner's entries
 * are Claude Code's transcript lines, compacted on the host and already in
 * that one shape for every agent (`attachment.chat`); this narrows each one
 * once, and drops what is not a message (a malformed line, the status line
 * the chat view also reads).
 */
export class SessionTranscriptMapper {
  /** A page read off the host, its entries already narrowed and redacted. */
  static toPage(
    page: HostTranscriptPage,
    read: {
      entries: SessionTranscriptEntry[];
      status: SessionTranscriptStatus;
      redactions: number;
      nextCursor: string | null;
      startCursor: string | null;
      restarted: boolean;
    },
  ): SessionTranscriptPage {
    return {
      status: read.status,
      reason: null,
      detail: null,
      vendorUrl: null,
      entries: read.entries,
      nextCursor: read.nextCursor,
      startCursor: read.startCursor,
      atEnd: page.atEnd,
      hasEarlier: page.from > 0,
      restarted: read.restarted,
      dropped: page.dropped ?? 0,
      redactions: read.redactions,
    };
  }

  /** An answer with nothing read, and why. */
  static unread(
    status: SessionTranscriptStatus,
    reason: SessionTranscriptReason,
    extra: { detail?: string | null; vendorUrl?: string | null } = {},
  ): SessionTranscriptPage {
    return {
      status,
      reason,
      detail: extra.detail ?? null,
      vendorUrl: extra.vendorUrl ?? null,
      entries: [],
      nextCursor: null,
      startCursor: null,
      atEnd: false,
      hasEarlier: false,
      restarted: false,
      dropped: 0,
      redactions: 0,
    };
  }

  /**
   * The entries a person could have typed, oldest first: {@link toEntries}
   * without the lines the agent wrote under the person's role, which Claude
   * Code flags: a skill's or a command's expansion (`isMeta`), a subagent's
   * conversation (`isSidechain`), the summary a compaction left (`isCompactSummary`).
   */
  static toTypedEntries(raw: readonly string[]): SessionTranscriptEntry[] {
    return SessionTranscriptMapper.toEntries(
      raw.filter((line) => {
        try {
          const entry = recordOf(JSON.parse(line));
          return !entry.isMeta && !entry.isSidechain && !entry.isCompactSummary;
        } catch {
          return false;
        }
      }),
    );
  }

  /**
   * The entries a page carried, oldest first; one that is not a message is
   * left out. A text the host sent in pieces (one over the chat view's cut, on
   * a runner that sends it whole) is joined back into one part: a piece is
   * the first block of the entry after the one it continues, from the same
   * line, and says at which byte of the text it starts (`continues`). One that
   * does not start where the text so far ends (the page left a piece out) is
   * a part of its own, marked cut, so no gap is passed off as whole.
   */
  static toEntries(raw: readonly string[]): SessionTranscriptEntry[] {
    const entries: SessionTranscriptEntry[] = [];
    /** The last entry, and where in its text its first part starts (0 unless it is a piece cut off from the one before). */
    let open: { entry: SessionTranscriptEntry; base: number } | null = null;
    for (const line of raw) {
      const entry = SessionTranscriptMapper.toEntry(line);
      if (!entry) continue;
      const at = SessionTranscriptMapper.continuesAt(line);
      const [first, ...rest] = entry.parts;
      if (at !== null && first?.kind === 'text' && open && open.entry.id === entry.id) {
        const parts: SessionTranscriptPart[] = open.entry.parts;
        const last: SessionTranscriptPart | undefined = parts.at(-1);
        const ends: number | null =
          last?.kind === 'text'
            ? (parts.length === 1 ? open.base : 0) + Buffer.byteLength(last.text ?? '', 'utf8')
            : null;
        if (last && ends === at) {
          last.text = `${last.text ?? ''}${first.text ?? ''}`;
          last.truncated = first.truncated;
          parts.push(...rest);
          continue;
        }
      }
      if (at !== null && first?.kind === 'text') first.truncated = true;
      entries.push(entry);
      open = { entry, base: at ?? 0 };
    }
    return entries;
  }

  /** Where in a text the entry's first block starts, when it continues one; null otherwise. */
  private static continuesAt(line: string): number | null {
    try {
      const content = recordOf(recordOf(JSON.parse(line)).message).content;
      const first = Array.isArray(content) ? recordOf(content[0]) : {};
      return Number.isSafeInteger(first.continues) && (first.continues as number) > 0
        ? (first.continues as number)
        : null;
    } catch {
      return null;
    }
  }

  static toEntry(line: string): SessionTranscriptEntry | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return null;
    }
    const entry = recordOf(parsed);
    const message = recordOf(entry.message);
    if (!entry.message) return null;
    const parts = SessionTranscriptMapper.toParts(message.content);
    if (parts.length === 0) return null;
    return {
      id: textOf(entry.uuid),
      at: timeOf(entry.timestamp),
      role: SessionTranscriptMapper.roleOf(message.role, entry.type),
      parts,
    };
  }

  private static roleOf(role: unknown, type: unknown): SessionTranscriptRole {
    if (role === 'user' || role === 'assistant') return role;
    if (type === 'user' || type === 'assistant') return type;
    return 'system';
  }

  private static toParts(content: unknown): SessionTranscriptPart[] {
    if (typeof content === 'string') {
      return content ? [SessionTranscriptMapper.part('text', content)] : [];
    }
    if (!Array.isArray(content)) return [];
    return content.flatMap((value): SessionTranscriptPart[] => {
      const block = recordOf(value);
      const truncated = block.truncated === true;
      switch (block.type) {
        case 'text': {
          const text = textOf(block.text);
          return text ? [SessionTranscriptMapper.part('text', text, { truncated })] : [];
        }
        case 'thinking': {
          const text = textOf(block.thinking);
          return text ? [SessionTranscriptMapper.part('thinking', text, { truncated })] : [];
        }
        case 'tool_use':
          return [
            SessionTranscriptMapper.part('tool_call', SessionTranscriptMapper.json(block.input), {
              tool: textOf(block.name),
              truncated,
            }),
          ];
        case 'tool_result':
          return [
            SessionTranscriptMapper.part('tool_result', textOf(block.content) ?? '', {
              isError: block.is_error === true,
              truncated,
            }),
          ];
        case 'image':
          return [SessionTranscriptMapper.part('image', null)];
        default:
          return [];
      }
    });
  }

  private static part(
    kind: SessionTranscriptPart['kind'],
    text: string | null,
    extra: Partial<Pick<SessionTranscriptPart, 'tool' | 'isError' | 'truncated'>> = {},
  ): SessionTranscriptPart {
    return {
      kind,
      text,
      tool: extra.tool ?? null,
      isError: extra.isError ?? false,
      truncated: extra.truncated ?? false,
    };
  }

  private static json(value: unknown): string {
    if (value === undefined) return '{}';
    try {
      return JSON.stringify(value);
    } catch {
      return '{}';
    }
  }
}
