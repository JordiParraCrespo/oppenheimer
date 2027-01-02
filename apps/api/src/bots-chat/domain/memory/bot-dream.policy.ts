import {
  BOT_DREAM_FACTS_MIN,
  BOT_DREAM_INTERVAL_MS,
  BOT_DREAM_NOTE_MAX,
  BOT_DREAM_WRITES_MIN,
  BOT_MEMORY_FACT_MAX,
  BOT_MEMORY_FACTS_MAX,
  type BotAuthor,
  type BotDreamActivity,
  type BotId,
  type BotMemoryScope,
  type BotMemoryTier,
  type BotMessageRole,
  type OrganizationId,
  oneLine,
} from '@oppenheimer/shared';
import { calendarDayIn, Duration, Time } from '@oppenheimer/shared/time';
import { uuidV5 } from '../follow-ups/bot-routine.policy';
import { estimateTokens } from '../messages/bot-history.policy';
import { BotMessageEntity } from '../messages/bot-message.entity';
import { promptText } from '../tools/bot-prompt-text.policy';
import { startOf } from '../tools/bot-tool-text.policy';
import { fencedAnswer } from '../turns/bot-job-answer.policy';
import {
  MEMORY_CHOICE_RULE,
  memoryNameOf,
  memoryScopeOf,
  NOTE_RULES,
  REMEMBER_MEMORY,
} from './bot-memory.policy';

/** A fact as the dream reads it. */
export interface DreamFact {
  id: string;
  /** The bot that keeps it: the dreaming bot, or another bot of its owner for a shared `person` fact. */
  botId: BotId;
  content: string;
  tier: BotMemoryTier;
  scope: BotMemoryScope;
  source: BotAuthor;
  createdAt: Date;
  /** When it was last written: the dream's write is refused if it changed since it was read. */
  updatedAt: Date;
}

/** A fact of the memory the dream leaves in place of the ones it read: one it wrote, or one of them as it was. */
export interface DreamedFact {
  content: string;
  tier: BotMemoryTier;
  scope: BotMemoryScope;
  /** The newest of the facts it was made from, so a dated `log` entry keeps its day; now for a new one. */
  createdAt: Date;
  /** The fact this one is, in the same words, part and memory: it is left where it is. Null for one the dream wrote. */
  keeps: string | null;
}

/** What a dream's answer says to write. */
export interface DreamPlan {
  facts: DreamedFact[];
  note: string | null;
}

/** A message of the conversation the dream checks the memory against. */
export interface DreamMessage {
  role: BotMessageRole;
  content: string;
  createdAt: Date;
}

/** Whether a turn's end should start a dream: what the memory holds, and when the last one ran. */
export interface DreamTrigger {
  /** The facts the dream would rewrite: the bot's own, that it wrote itself. */
  rewritable: number;
  /** The bot's facts written (saved or changed) since its last dream, or since it began. */
  writesSince: number;
  /** When the last dream ran; null before the first. */
  lastDreamAt: Date | null;
  /** Whether the bot may change its own memory ("Learn automatically"). */
  learns: boolean;
}

/**
 * When a bot dreams on its own: only a bot
 * that may change its own memory, once it keeps enough of its own facts to
 * have something to tidy, has written enough since the last dream to have
 * made a mess, and has not dreamed in the last day. A dream costs a model
 * call on the owner's key, so a quiet bot does not pay for one.
 */
export function shouldDream(trigger: DreamTrigger, now: Date): boolean {
  if (!trigger.learns) return false;
  if (trigger.rewritable < BOT_DREAM_FACTS_MIN) return false;
  if (trigger.writesSince < BOT_DREAM_WRITES_MIN) return false;
  return (
    !trigger.lastDreamAt ||
    Time.fromDate(now)
      .since(Time.fromDate(trigger.lastDreamAt))
      .compareTo(Duration.milliseconds(BOT_DREAM_INTERVAL_MS)) >= 0
  );
}

/**
 * The facts a dream rewrites: those the bot wrote itself and keeps. What the
 * person wrote in Settings → Memory is theirs and stays word for word, and a
 * fact another bot shares is that bot's to change; the dream reads both, so
 * it neither repeats nor contradicts them.
 */
export function rewritableFacts(facts: readonly DreamFact[], botId: BotId): DreamFact[] {
  return facts.filter((fact) => fact.botId === botId && fact.source === 'bot');
}

/** The most new facts one dream may add that no fact it read stands behind. */
export const BOT_DREAM_NEW_MAX = 5;

/**
 * The share of the facts it rewrites a dream must keep. A dream that keeps
 * fewer has read the memory wrong more likely than it has found that much of
 * it stale, so nothing it wrote is used.
 */
export const BOT_DREAM_KEEP_MIN = 0.2;

/** The most tokens of conversation a dream reads, newest kept. */
export const BOT_DREAM_TRANSCRIPT_TOKENS = 24_000;

/** The most messages a dream reads before the budget decides. */
export const BOT_DREAM_READ_MAX = 400;

/**
 * The dreamer's system prompt (from Managed Agents' dreams and
 * "Components of agent memory"): the notes are predictions of what will
 * matter, written in the moment; the conversation is the ground truth to
 * check them against. Run with the bot's own provider, model and key, and
 * no tools.
 */
export const BOT_DREAMER_PROMPT = promptText('memory/job-dream.system', {
  memoryFactMax: String(BOT_MEMORY_FACT_MAX),
  memoryChoiceRule: MEMORY_CHOICE_RULE,
  dreamNewMax: String(BOT_DREAM_NEW_MAX),
  ...NOTE_RULES,
});

/** The references a dream's request gives the facts it rewrites, in order. */
export function factRefs(facts: readonly DreamFact[]): Map<string, DreamFact> {
  return new Map(facts.map((fact, index) => [`n${index + 1}`, fact]));
}

/**
 * The dream's message: the facts to rewrite, those to leave, and the
 * conversation, each fenced as data. Facts are listed oldest first, so the
 * model reads them in the order they were learned.
 */
export function composeDreamRequest(input: {
  rewrite: Map<string, DreamFact>;
  keep: readonly DreamFact[];
  summary: string | null;
  messages: readonly DreamMessage[];
}): string {
  const rewrite = [...input.rewrite].map(
    ([ref, fact]) =>
      `[${ref}] (${fact.tier}, ${memoryNameOf(fact.scope)}, ${calendarDayIn(fact.createdAt, 'UTC')}) ${oneLine(fact.content)}`,
  );
  const keep = input.keep.map(
    (fact) => `- (${fact.tier}, ${memoryNameOf(fact.scope)}) ${oneLine(fact.content)}`,
  );
  return [
    '<notes_to_rewrite>',
    rewrite.join('\n'),
    '</notes_to_rewrite>',
    '<notes_to_leave>',
    keep.length ? keep.join('\n') : '(none)',
    '</notes_to_leave>',
    '<conversation_summary>',
    input.summary?.trim() || '(none)',
    '</conversation_summary>',
    '<latest_messages>',
    dreamTranscript(input.messages) || '(none)',
    '</latest_messages>',
  ].join('\n');
}

const SPEAKERS: Partial<Record<BotMessageRole, string>> = {
  user: 'person',
  assistant: 'bot',
  event: 'oppenheimer',
};

/** The newest messages that fit `BOT_DREAM_TRANSCRIPT_TOKENS`, oldest first; activity lines left out. */
export function dreamTranscript(messages: readonly DreamMessage[]): string {
  const lines: string[] = [];
  let used = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const speaker = SPEAKERS[message.role];
    if (!speaker || !message.content.trim()) continue;
    const line = `${speaker} (${calendarDayIn(message.createdAt, 'UTC')}): ${message.content.trim()}`;
    used += estimateTokens(line);
    if (used > BOT_DREAM_TRANSCRIPT_TOKENS) break;
    lines.push(line);
  }
  return lines.reverse().join('\n\n');
}

/**
 * What a dream's answer says to write, or null when nothing of it should be
 * used. Read whole, then inside a code fence. Each note is trimmed and
 * checked: an empty one, one past `BOT_MEMORY_FACT_MAX`, or one with a tier
 * or a memory the store does not know is left out, as is an exact repeat.
 * A note's `from` keeps only references the request gave; a note with none
 * is new, unless it repeats a fact word for word, and past
 * `BOT_DREAM_NEW_MAX` new ones the rest are left out.
 *
 * The whole answer is refused when it keeps fewer than `BOT_DREAM_KEEP_MIN`
 * of the facts it rewrites, keeps none, or would hold more than the bot may
 * keep beside the facts it leaves (`BOT_MEMORY_FACTS_MAX`): the memory as
 * it is beats one the dream got badly wrong.
 */
export function readDream(
  answer: string,
  refs: Map<string, DreamFact>,
  left: number,
  now: Date,
): DreamPlan | null {
  const parsed = parseAnswer(answer);
  if (!parsed || !Array.isArray(parsed.notes)) return null;
  const facts: DreamedFact[] = [];
  const seen = new Set<string>();
  let added = 0;
  for (const raw of parsed.notes) {
    const note = readNote(raw, refs);
    if (!note) continue;
    const key = note.content.toLowerCase();
    if (seen.has(key)) continue;
    if (note.sources.length === 0) {
      if (added >= BOT_DREAM_NEW_MAX) continue;
      added += 1;
    }
    seen.add(key);
    const newest = note.sources.reduce<Date | null>(
      (latest, fact) => (!latest || fact.createdAt > latest ? fact.createdAt : latest),
      null,
    );
    facts.push({
      content: note.content,
      tier: note.tier,
      scope: note.scope,
      createdAt: newest ?? now,
      keeps: note.kept?.id ?? null,
    });
  }
  if (facts.length === 0) return null;
  if (facts.length < Math.ceil(refs.size * BOT_DREAM_KEEP_MIN)) return null;
  if (facts.length + left > BOT_MEMORY_FACTS_MAX) return null;
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? startOf(oneLine(parsed.summary), BOT_DREAM_NOTE_MAX)
      : null;
  return { facts, note: summary };
}

/** Compared as the dream was shown it, on one line. */
function isLeftAsItWas(fact: DreamFact, note: Omit<DreamedFact, 'createdAt' | 'keeps'>): boolean {
  return (
    oneLine(fact.content) === note.content && fact.tier === note.tier && fact.scope === note.scope
  );
}

function readNote(
  raw: unknown,
  refs: Map<string, DreamFact>,
):
  | (Omit<DreamedFact, 'createdAt' | 'keeps'> & { kept: DreamFact | null; sources: DreamFact[] })
  | null {
  if (!raw || typeof raw !== 'object') return null;
  const note = raw as Record<string, unknown>;
  if (typeof note.content !== 'string') return null;
  const content = oneLine(note.content);
  if (!content || content.length > BOT_MEMORY_FACT_MAX) return null;
  if (note.tier !== 'profile' && note.tier !== 'log') return null;
  if (!REMEMBER_MEMORY.some((memory) => memory === note.memory)) return null;
  const from = Array.isArray(note.from) ? note.from : [];
  const sources = from
    .map((ref) => (typeof ref === 'string' ? refs.get(ref.replace(/^\[|\]$/g, '')) : undefined))
    .filter((fact): fact is DreamFact => fact !== undefined);
  const line: Omit<DreamedFact, 'createdAt' | 'keeps'> = {
    content,
    tier: note.tier,
    scope: memoryScopeOf(note.memory as (typeof REMEMBER_MEMORY)[number]),
  };
  // A fact repeated word for word is that fact, whether or not the note says it is from it.
  const kept = [...sources, ...refs.values()].find((fact) => isLeftAsItWas(fact, line)) ?? null;
  return { ...line, kept, sources: kept && !sources.includes(kept) ? [...sources, kept] : sources };
}

function parseAnswer(answer: string): { notes?: unknown; summary?: unknown } | null {
  const whole = answer.trim();
  const fenced = fencedAnswer(whole);
  for (const candidate of [whole, ...(fenced ? [fenced] : [])]) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // The next candidate.
    }
  }
  return null;
}

/** What the bot reads, and the chat draws, when a dream rewrote its memory or was undone. */
export function dreamLine(dream: {
  id: string;
  organizationId: OrganizationId;
  botId: BotId;
  activity: BotDreamActivity;
  factsBefore: number;
  factsAfter: number;
  note: string | null;
  at: Date;
}): BotMessageEntity {
  const line = BotMessageEntity.create({
    id: dream.id,
    createdAt: dream.at,
    updatedAt: dream.at,
    props: {
      organizationId: dream.organizationId,
      botId: dream.botId,
      turnId: null,
      role: 'event',
      content: dreamText(dream),
      event: {
        kind: 'dream',
        activity: dream.activity,
        dreamId: dream.id,
        factsBefore: dream.factsBefore,
        factsAfter: dream.factsAfter,
      },
      steps: [],
      position: 0,
    },
  });
  line.validate();
  return line;
}

/** The RFC 4122 namespace of an undo line's id. `bot_message.id` is a uuid. */
const DREAM_UNDO_NAMESPACE = '0b6d2f4e-8a1c-4e7b-9d3f-5c2a1e8b7d60';

/** The chat line of a dream's undo: one per dream, however often the undo is asked. */
export function undoLineId(dreamId: string): string {
  return uuidV5(`undo:${dreamId}`, DREAM_UNDO_NAMESPACE);
}

function dreamText(dream: {
  activity: BotDreamActivity;
  factsBefore: number;
  factsAfter: number;
  note: string | null;
}): string {
  if (dream.activity === 'undone') {
    return promptText('memory/wake-dream.undone', {
      factsBefore: String(dream.factsBefore),
    });
  }
  const note = dream.note ? ` ${dream.note}` : '';
  return promptText('memory/wake-dream.tidied', {
    factsBefore: String(dream.factsBefore),
    factsAfter: String(dream.factsAfter),
    note,
  });
}

/** A bot's latest dream as stored. */
export interface StoredDream {
  id: string;
  organizationId: OrganizationId;
  botId: BotId;
  factsBefore: number;
  factsAfter: number;
  note: string | null;
  createdAt: Date;
  undoneAt: Date | null;
}

/** A bot's latest dream, and whether one its owner asked for is under way. */
export interface DreamState {
  latest: StoredDream | null;
  pending: boolean;
}
