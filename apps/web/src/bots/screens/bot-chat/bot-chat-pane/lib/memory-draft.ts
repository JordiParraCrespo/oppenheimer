import { type BotMemoryFactEntity, isFactAsRead } from '@oppenheimer/frontend-consumer';
import { storedTexts } from '@oppenheimer/frontend-web';
import {
  BOT_MEMORY_TIERS,
  type BotMemoryTier,
  type SaveBotMemoryDto,
} from '@oppenheimer/shared/schemas/bot';
import { z } from 'zod';

/** What a line of the memory says, and the part of the document it is in. */
export interface MemoryLine {
  content: string;
  tier: BotMemoryTier;
}

/** A line as the document shows it: a fact with what the person made of it, or one they added. */
export interface MemoryRow extends MemoryLine {
  id: string;
  /** Null for a line that is not a fact yet, or whose fact the bot forgot meanwhile. */
  fact: BotMemoryFactEntity | null;
  /** It was a fact when the person came to it, though the bot may have forgotten it since. */
  stored: boolean;
  /** The person changed it, or added it, and it is not saved. */
  touched: boolean;
}

export type MemoryRows = Record<BotMemoryTier, MemoryRow[]>;

const lineSchema = z.object({ content: z.string(), tier: z.enum(BOT_MEMORY_TIERS) });
const draftSchema = z.object({
  /**
   * Facts that read differently now, each with the `updatedAt` it was read at.
   * No `content` where only its part changed; `tier` is the person's where they
   * moved it, and else the part it was in, for a line whose fact goes.
   */
  changed: z.record(
    z.string(),
    lineSchema
      .partial({ content: true })
      .extend({ seenAt: z.string(), moved: z.boolean().optional() }),
  ),
  added: z.record(z.string(), lineSchema),
  /** Facts taken out, by the `updatedAt` each was read at. */
  removed: z.record(z.string(), z.string()),
  /** Lines that stand under another one (under the heading when `after` is null), the latest last. */
  placed: z.array(z.object({ id: z.string(), after: z.string().nullable() })),
});

/**
 * What the person did to a bot's memory and has not saved. It holds their
 * lines alone, so what the bot learns meanwhile shows among them.
 */
export type MemoryDraft = z.infer<typeof draftSchema>;

export const NO_DRAFT: MemoryDraft = { changed: {}, added: {}, removed: {}, placed: [] };

/** The unsaved lines of each bot's memory, kept on this device as `fileDrafts` keeps a file's text. */
export const memoryDrafts = storedTexts('oppenheimer.bot-memory-draft.');

export function keptMemoryDraft(draft: MemoryDraft): string {
  const { changed, added, removed, placed } = draft;
  const empty =
    placed.length === 0 &&
    [changed, added, removed].every((lines) => Object.keys(lines).length === 0);
  return empty ? '' : JSON.stringify(draft);
}

export function readMemoryDraft(kept: string): MemoryDraft {
  if (!kept) return NO_DRAFT;
  try {
    return draftSchema.safeParse(JSON.parse(kept)).data ?? NO_DRAFT;
  } catch {
    return NO_DRAFT;
  }
}

const factOf = (facts: readonly BotMemoryFactEntity[], id: string) =>
  facts.find((fact) => fact.id === id) ?? null;

const without = <Value>(lines: Record<string, Value>, id: string): Record<string, Value> =>
  Object.fromEntries(Object.entries(lines).filter(([each]) => each !== id));

/** How the person left the line; null for one they took out, or that is not there. */
function lineIn(
  draft: MemoryDraft,
  facts: readonly BotMemoryFactEntity[],
  id: string,
): MemoryLine | null {
  if (id in draft.removed) return null;
  const fact = factOf(facts, id);
  const changed = draft.changed[id];
  if (!changed) return draft.added[id] ?? fact;
  const content = changed.content ?? fact?.content;
  const tier = fact && !changed.moved ? fact.tier : changed.tier;
  return content === undefined ? null : { content, tier };
}

/**
 * The `updatedAt` of the fact the person wrote over, which a later read of it
 * does not move. A line they added that is a fact by now was saved with no
 * answer to say so: they know it only as it was made.
 */
function readAt(
  draft: MemoryDraft,
  id: string,
  fact: BotMemoryFactEntity | null,
): string | undefined {
  const known = draft.changed[id]?.seenAt ?? draft.removed[id];
  if (known || !fact) return known;
  return (id in draft.added ? fact.createdAt : fact.updatedAt).toISOString();
}

/** `id` reads as `line` from now on, or is taken out. A fact back as it was is no change. */
function withLine(
  draft: MemoryDraft,
  facts: readonly BotMemoryFactEntity[],
  id: string,
  line: MemoryLine | null,
): MemoryDraft {
  const fact = factOf(facts, id);
  const seenAt = readAt(draft, id, fact);
  const next = droppedLine(draft, id);
  if (!line) {
    if (fact && seenAt) next.removed[id] = seenAt;
    return next;
  }
  const { content, tier } = line;
  if (!seenAt) next.added[id] = { content, tier };
  else if (fact?.content !== content) {
    const moved = fact ? fact.tier !== tier : draft.changed[id]?.moved;
    next.changed[id] = { content, tier, moved, seenAt };
  } else if (fact.tier !== tier) next.changed[id] = { tier, moved: true, seenAt };
  return next;
}

/**
 * The document: the facts in their two parts, in the order they are read in,
 * as the person left them. A line they added or moved stands where they put it.
 */
export function memoryRows(facts: readonly BotMemoryFactEntity[], draft: MemoryDraft): MemoryRows {
  const rows: MemoryRows = { profile: [], log: [] };
  const listed = new Map(facts.map((fact) => [fact.id, fact]));
  const unlisted = [...Object.keys(draft.changed), ...Object.keys(draft.added)];
  for (const id of [...listed.keys(), ...unlisted.filter((each) => !listed.has(each))]) {
    const fact = listed.get(id) ?? null;
    const line = lineIn(draft, fact ? [fact] : [], id);
    if (!line) continue;
    const { content, tier } = line;
    const touched = !fact || fact.content !== content.trim() || fact.tier !== tier;
    const stored = fact !== null || id in draft.changed;
    rows[tier].push({ id, content, tier, fact, stored, touched });
  }
  for (const { id, after } of draft.placed) {
    for (const part of [rows.profile, rows.log]) {
      const from = part.findIndex((row) => row.id === id);
      const [row] = from < 0 ? [] : part.splice(from, 1);
      if (!row) continue;
      const under = part.findIndex((each) => each.id === after);
      // Under a line that is gone, or in the other part now, it stays where it was.
      const at = under < 0 && after !== null ? from : under + 1;
      part.splice(at, 0, row);
    }
  }
  return rows;
}

/**
 * What a save sends: the lines that differ from the facts, or that were only
 * put elsewhere, in the order they are read in. One left empty forgets its
 * fact. One whose fact is gone is sent as it was, for the API to refuse and the
 * person to answer. One the person added or moved names the line it stands
 * under, of those that stay.
 */
export function memorySave(
  draft: MemoryDraft,
  facts: readonly BotMemoryFactEntity[],
): SaveBotMemoryDto {
  const save: SaveBotMemoryDto = { changed: [], added: [], removed: [] };
  const placed = new Set(draft.placed.map(({ id }) => id));
  for (const rows of Object.values(memoryRows(facts, draft))) {
    let after: string | null = null;
    for (const { id, tier, fact, touched, ...row } of rows) {
      const content = row.content.trim();
      const seenAt = readAt(draft, id, fact);
      if (!touched && !placed.has(id)) {
        after = id;
        continue;
      }
      if (content === '') {
        if (seenAt) save.removed.push({ id, seenAt });
        continue;
      }
      if (!seenAt) save.added.push({ id, content, tier, after });
      else save.changed.push({ id, content, tier, seenAt, ...(placed.has(id) && { after }) });
      after = id;
    }
  }
  for (const [id, seenAt] of Object.entries(draft.removed)) save.removed.push({ id, seenAt });
  return save;
}

/** Whether a save would send anything, which is what "unsaved" means wherever it is said. */
export function isUnsaved(draft: MemoryDraft, facts: readonly BotMemoryFactEntity[]): boolean {
  return !savesNothing(memorySave(draft, facts));
}

export function savesNothing(save: SaveBotMemoryDto): boolean {
  return save.changed.length + save.added.length + save.removed.length === 0;
}

/**
 * The draft over the facts as they are now (`after`), for the lines of `ids`:
 * after a save, what the person typed while it was on its way; after a refused
 * one they stand by, the same lines over what the bot wrote. `before` is what
 * the draft was typed over. A space at a line's end is not saved, so it is no
 * change either, but in the line being typed in (`typing`).
 */
export function rebasedDraft(
  draft: MemoryDraft,
  before: readonly BotMemoryFactEntity[],
  after: readonly BotMemoryFactEntity[],
  ids: readonly string[],
  typing: string | null = null,
): MemoryDraft {
  return ids.reduce((next, id) => {
    const left = lineIn(draft, before, id);
    const line = left && id !== typing ? { ...left, content: left.content.trim() } : left;
    const forgotten = !line?.content.trim() && !factOf(after, id);
    return forgotten ? droppedLine(next, id) : withLine(droppedLine(next, id), after, id, line);
  }, draft);
}

/**
 * What is left of the draft once `sent` is saved. `saved` is read after the
 * write, so a fact in it may say something else already, or be gone. What the
 * person sent and left alone is settled then; what they went on typing stays
 * over the fact as they read it, for the next save to be refused over it.
 */
export function draftAfterSave(
  draft: MemoryDraft,
  before: readonly BotMemoryFactEntity[],
  saved: readonly BotMemoryFactEntity[],
  sent: SaveBotMemoryDto,
  typing: string | null = null,
): MemoryDraft {
  const written = [...sent.changed, ...sent.added];
  const overtaken = written.filter((line) => !readsAs(factOf(saved, line.id), line));
  const asSent = overtaken.filter((line) => readsAs(lineIn(draft, before, line.id), line));
  const skipped = new Set(overtaken.map(({ id }) => id));
  const settled = [...written, ...sent.removed]
    .map(({ id }) => id)
    .filter((id) => !skipped.has(id));
  const left = withoutLines(
    draft,
    asSent.map(({ id }) => id),
  );
  return rebasedDraft(
    { ...left, placed: placesAfterSave(draft, before, sent) },
    before,
    saved,
    settled,
    typing,
  );
}

/**
 * The places a save has not stored: those of other lines, and where a line of
 * `sent` was moved since. From the top, so one under another goes in after it.
 */
function placesAfterSave(
  draft: MemoryDraft,
  before: readonly BotMemoryFactEntity[],
  sent: SaveBotMemoryDto,
): MemoryDraft['placed'] {
  const written = new Map([...sent.changed, ...sent.added].map((line) => [line.id, line]));
  const placed = new Set(draft.placed.map(({ id }) => id));
  const places: MemoryDraft['placed'] = [];
  for (const rows of Object.values(memoryRows(before, draft))) {
    let above: string | null = null;
    let sentUnder: string | null = null;
    for (const { id, tier, content } of rows) {
      const line = written.get(id);
      const isStored = line
        ? line.tier === tier && (!placed.has(id) || line.after === sentUnder)
        : !placed.has(id);
      if (!isStored) places.push({ id, after: above });
      above = id;
      // An empty line is not sent, so no other was sent as under it.
      if (content.trim()) sentUnder = id;
    }
  }
  return places;
}

const readsAs = (line: MemoryLine | null, sent: MemoryLine) =>
  line?.content.trim() === sent.content && line.tier === sent.tier;

function droppedLine(draft: MemoryDraft, id: string): MemoryDraft {
  return {
    ...draft,
    changed: without(draft.changed, id),
    added: without(draft.added, id),
    removed: without(draft.removed, id),
  };
}

/** The person's lines over a fact that says something else now, or is gone. */
export function outdatedLines(draft: MemoryDraft, facts: readonly BotMemoryFactEntity[]): string[] {
  const { changed, removed } = memorySave(draft, facts);
  return [...changed, ...removed]
    .filter(({ id, seenAt }) => !isFactAsRead(factOf(facts, id), seenAt))
    .map(({ id }) => id);
}

/** Facts that were taken out and say something else now are empty lines again, for that to be read under them. */
export function removedAsLines(
  draft: MemoryDraft,
  facts: readonly BotMemoryFactEntity[],
): MemoryDraft {
  const changed = { ...draft.changed };
  const removed = { ...draft.removed };
  for (const [id, seenAt] of Object.entries(draft.removed)) {
    const fact = factOf(facts, id);
    if (!fact || isFactAsRead(fact, seenAt)) continue;
    changed[id] = { content: '', tier: fact.tier, seenAt };
    delete removed[id];
  }
  return { ...draft, changed, removed };
}

/** Whose words stay after a refused save: the person's, or those the facts have now. */
export type MemoryAnswer = 'mine' | 'new';

/** Whether a line of `ids` has a fact that says something else than the person was shown. */
export function readsAnew(
  ids: readonly string[],
  shown: readonly BotMemoryFactEntity[],
  now: readonly BotMemoryFactEntity[],
): boolean {
  return ids.some((id) => {
    const [was, is] = [factOf(shown, id), factOf(now, id)];
    return was ? !isFactAsRead(is, was.updatedAt.toISOString()) : is !== null;
  });
}

/** Those lines given up for what the bot remembers now. */
export function withoutLines(draft: MemoryDraft, ids: readonly string[]): MemoryDraft {
  const given = new Set(ids);
  const placed = draft.placed.filter(({ id }) => !given.has(id));
  return { ...ids.reduce(droppedLine, draft), placed };
}

/** The document being edited: what is stored, and what the person made of it. */
export interface MemoryPage {
  facts: readonly BotMemoryFactEntity[];
  draft: MemoryDraft;
}

export function typedLine({ facts, draft }: MemoryPage, id: string, content: string): MemoryDraft {
  const line = lineIn(draft, facts, id);
  return line ? withLine(draft, facts, id, { ...line, content }) : draft;
}

/** A new line under `after`, or at the top of its part. */
export function addedLine(
  { facts, draft }: MemoryPage,
  id: string,
  line: MemoryLine,
  after: string | null,
): MemoryDraft {
  const next = withLine(draft, facts, id, line);
  return { ...next, placed: [...next.placed, { id, after }] };
}

/** The line taken out. What stood under it stands under `above`, the line before it. */
export function removedLine(
  { facts, draft }: MemoryPage,
  id: string,
  above: string | null,
): MemoryDraft {
  const next = withLine(draft, facts, id, null);
  return { ...next, placed: placesWithout(next.placed, id, above) };
}

function placesWithout(
  placed: MemoryDraft['placed'],
  id: string,
  above: string | null,
): MemoryDraft['placed'] {
  return placed
    .filter((place) => place.id !== id)
    .map((place) => (place.after === id ? { ...place, after: above } : place));
}

/**
 * The line in the other part, under `after`; one back in the part its fact is in
 * goes to its place there. What stood under it stands under the line above.
 */
export function movedLine(
  { facts, draft }: MemoryPage,
  id: string,
  tier: BotMemoryTier,
  after: string | null,
): MemoryDraft {
  const line = lineIn(draft, facts, id);
  if (!line || line.tier === tier) return draft;
  const part = memoryRows(facts, draft)[line.tier];
  const above = part[part.findIndex((row) => row.id === id) - 1]?.id ?? null;
  const next = withLine(draft, facts, id, { ...line, tier });
  const placed = placesWithout(next.placed, id, above);
  if (factOf(facts, id)?.tier === tier) return { ...next, placed };
  return { ...next, placed: [...placed, { id, after }] };
}

const LIST_SIGN = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** Pasted text as facts, one a line, without the signs of a list. */
export function pastedFacts(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(LIST_SIGN, '').trim())
    .filter(Boolean);
}
