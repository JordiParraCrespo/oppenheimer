import type {
  SessionTranscriptEntry,
  SessionTranscriptPart,
  SessionTranscriptRole,
} from '@oppenheimer/shared';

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
 * The entries a person could have typed, oldest first: {@link transcriptEntriesOf}
 * without the lines the agent wrote under the person's role, which Claude
 * Code flags: a skill's or a command's expansion (`isMeta`), a subagent's
 * conversation (`isSidechain`), the summary a compaction left (`isCompactSummary`).
 */
export function typedEntriesOf(raw: readonly string[]): SessionTranscriptEntry[] {
  return transcriptEntriesOf(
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
 * The entries a page carried, oldest first, in the shape a reader outside the
 * console gets (`SessionTranscriptEntry`). The runner's entries are Claude
 * Code's transcript lines, compacted on the host and already in that one shape
 * for every agent (`attachment.chat`). One that is not a message is left out: a
 * malformed line, the status line the chat view also reads. A text the host sent in pieces (one over the chat view's cut, on
 * a runner that sends it whole) is joined back into one part: a piece is
 * the first block of the entry after the one it continues, from the same
 * line, and says at which byte of the text it starts (`continues`). One that
 * does not start where the text so far ends (the page left a piece out) is
 * a part of its own, marked cut, so no gap is passed off as whole.
 */
export function transcriptEntriesOf(raw: readonly string[]): SessionTranscriptEntry[] {
  const entries: SessionTranscriptEntry[] = [];
  /** The last entry, and where in its text its first part starts (0 unless it is a piece cut off from the one before). */
  let open: { entry: SessionTranscriptEntry; base: number } | null = null;
  for (const line of raw) {
    const entry = entryOf(line);
    if (!entry) continue;
    const at = continuesAt(line);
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
function continuesAt(line: string): number | null {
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

function entryOf(line: string): SessionTranscriptEntry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  const entry = recordOf(parsed);
  const message = recordOf(entry.message);
  if (!entry.message) return null;
  const parts = partsOf(message.content);
  if (parts.length === 0) return null;
  return {
    id: textOf(entry.uuid),
    at: timeOf(entry.timestamp),
    role: roleOf(message.role, entry.type),
    parts,
  };
}

function roleOf(role: unknown, type: unknown): SessionTranscriptRole {
  if (role === 'user' || role === 'assistant') return role;
  if (type === 'user' || type === 'assistant') return type;
  return 'system';
}

function partsOf(content: unknown): SessionTranscriptPart[] {
  if (typeof content === 'string') {
    return content ? [partOf('text', content)] : [];
  }
  if (!Array.isArray(content)) return [];
  return content.flatMap((value): SessionTranscriptPart[] => {
    const block = recordOf(value);
    const truncated = block.truncated === true;
    switch (block.type) {
      case 'text': {
        const text = textOf(block.text);
        return text ? [partOf('text', text, { truncated })] : [];
      }
      case 'thinking': {
        const text = textOf(block.thinking);
        return text ? [partOf('thinking', text, { truncated })] : [];
      }
      case 'tool_use':
        return [
          partOf('tool_call', jsonOf(block.input), {
            tool: textOf(block.name),
            truncated,
          }),
        ];
      case 'tool_result':
        return [
          partOf('tool_result', textOf(block.content) ?? '', {
            isError: block.is_error === true,
            truncated,
          }),
        ];
      case 'image':
        return [partOf('image', null)];
      default:
        return [];
    }
  });
}

function partOf(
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

function jsonOf(value: unknown): string {
  if (value === undefined) return '{}';
  try {
    return JSON.stringify(value);
  } catch {
    return '{}';
  }
}
