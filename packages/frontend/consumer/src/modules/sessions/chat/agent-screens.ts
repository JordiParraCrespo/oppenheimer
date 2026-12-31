import { type ChatAgentId, hasChatOf } from '@oppenheimer/shared/agents';
import {
  type ChatActivity,
  claudeAtRest,
  claudeHoldsQuestion,
  clip,
  readAntigravity,
  readClaude,
  readCodex,
  readOpenCode,
} from './agent-activity';
import { grokAtRest, readGrok } from './agent-activity-grok';
import { hermesAsks, hermesAtRest, readHermes } from './agent-activity-hermes';
import { qwenAtRest, qwenFailure, readQwen } from './agent-activity-qwen';
import { lowestBox } from './screen-rows';

/** A question's picker, as an agent draws it. */
export interface ChatPicker {
  /** What its edge says: which question it is at, or that it is at the review. */
  edge: string;
  rows: readonly string[];
  /** The columns it has for what it says. */
  width: number;
  /** It has no row to spare, so some of what it says may be cut, or have another row's letters in its spaces. */
  full: boolean;
  /** The rows of the field for the person's own words; none while it is closed. */
  field: readonly string[] | null;
  /** It is at the review of the answers, whose Enter sends them. */
  reviews: boolean;
  /** The number of the option its cursor is on, where one goes; not to be trusted in a full box. */
  onOption: number | null;
  /** It is not as it opened: past its first question, an option ticked, or the field open. */
  begun: boolean;
}

/** What the console reads off one agent's screen, given as its rows top to bottom. */
interface AgentScreen {
  /** What it is doing; none when it is not working. */
  activity: (rows: readonly string[]) => ChatActivity | null;
  /**
   * Whether it is back at its prompt, for one whose transcript can leave a turn
   * open: stopped before its first word, killed in the middle of one, or failed
   * (Qwen Code), or whose stop key would quit it there (Hermes). Absent for any other.
   */
  atRest?: (rows: readonly string[]) => boolean;
  /** Why the turn on the screen failed, for an agent whose transcript does not say. */
  failure?: (rows: readonly string[]) => string | null;
  /**
   * How it says, on the last rows, that the next keys answer a question of its
   * own: a permission, a choice, a folder to trust, a sign-in, a menu left open.
   * A message typed then is lost, and its Enter takes whatever the cursor is
   * on, a permission's "Yes" included. A function reads the whole screen, for one
   * whose prompt stands under what it asks.
   */
  asks?: RegExp | ((rows: readonly string[]) => boolean);
  /** Its question's picker, for one that can lose some of the keys that answer it (ZCode); none while none is drawn. */
  picker?: (rows: readonly string[]) => ChatPicker | null;
  /** Whether a question waits to open until its prompt is empty, for one that holds it back. */
  holdsQuestion?: (rows: readonly string[]) => boolean;
}

const ZCODE_WORKING = /^\s*[\u2801-\u28ff]\s+esc to interrupt\b/u;
/** At work, with no words of its own for it. */
const NO_WORDS: ChatActivity = { verb: null, detail: null };

/** ZCode's question: "Question 2/3: <header>", its options, ticked or not, or "Other: <words>" over its hint; then "Review answers". */
function zcodePicker(rows: readonly string[]): ChatPicker | null {
  const box = lowestBox(rows);
  const at = /^(?:Question (\d+)\/\d+:|Review answers\b)/.exec(box?.edge ?? '');
  if (!box || !at) return null;
  const from = box.inside.findIndex((row) => /^Other:/.test(row));
  const hint = box.inside.findIndex((row) => /^Type.custom.answer\./.test(row));
  const choices = box.inside.filter((row) => /^..\(.\) /.test(row));
  const words = from < 0 || hint < from ? null : box.inside.slice(from, hint);
  return {
    edge: box.edge,
    rows: box.inside,
    width: box.width,
    // Under what it says it keeps one row empty.
    full: box.inside.at(-2) !== '',
    field: words?.map((row, index) => (index === 0 ? row.slice('Other: '.length) : row)) ?? null,
    reviews: at[1] === undefined,
    onOption: choices.findIndex((row) => row.startsWith('>')) + 1 || null,
    // In a full box an option is drawn over the words before it, but not over its tick.
    begun: words !== null || at[1] !== '1' || box.inside.some((row) => /^..\[x\] /.test(row)),
  };
}

/** Each agent with a chat, so one more does not compile until it says how its screen reads. */
const SCREENS: Readonly<Record<ChatAgentId, AgentScreen>> = {
  'claude-code': {
    activity: readClaude,
    atRest: claudeAtRest,
    holdsQuestion: claudeHoldsQuestion,
    asks: /\benter to (?:confirm|continue|select)\b|\besc to cancel\b|[([]\s*y\/n\s*[)\]]|^\s*\d\. 3rd-party platform\b/i,
  },
  codex: {
    activity: readCodex,
    asks: /\benter to (?:confirm|continue|submit answer)\b|\besc to cancel\b/i,
  },
  opencode: {
    activity: readOpenCode,
    // A narrow screen wraps the hints in the middle, or puts each over its key.
    asks: /⇆ select\b|\besc dismiss\s*$|^\s*(?:┃\s*)?(?:enter confirm\s+esc cancel\s*$|↑↓ select enter submit\b|⇆\s+↑↓\s+enter\s+esc\b)/u,
  },
  antigravity: {
    activity: readAntigravity,
    // At work its footer is "esc to cancel", which is none of these.
    asks: /^\s*(?:Keyboard: )?(?:↑\/↓ Navigate|shift\+up\/down Navigate|enter (?:Select|Submit)\b(?! · tab)|y send\b)|\besc (?:cancel|close|back|dismiss|done)\s*$/iu,
  },
  grok: {
    activity: readGrok,
    atRest: grokAtRest,
    // At a question or a permission, with its own words being typed, with the
    // conversation scrolled while one stands, at a plan to approve or a sign-in.
    asks: /^\s*(?:\d(?:\/\d)?:select|Tab:(?:next answer|permission)|Enter:submit|c:comment|ctrl\+q\s+quit)\b/,
  },
  qwen: {
    activity: (rows) => readQwen(rows, clip),
    atRest: qwenAtRest,
    failure: qwenFailure,
    asks: /^\W*(?:Waiting for (?:user confirmation|sign-in)|Connect a Provider)\b|^\W*(?:↑\/↓: Navigate|↑↓ to navigate)\b/u,
  },
  zcode: {
    // At work it says only that Escape stops it (CLI 0.18.0).
    activity: (rows) => (rows.some((row) => ZCODE_WORKING.test(row)) ? NO_WORDS : null),
    // What it asks takes its prompt's place, in the one box whose corners are square.
    asks: /^\s*└─{8,}┘\s*$/u,
    picker: zcodePicker,
  },
  hermes: { activity: readHermes, atRest: hermesAtRest, asks: hermesAsks },
};

/**
 * A question of the agent's own that its screen ends on: `open`, which takes
 * the next key as its answer, or `held`, which opens as soon as its prompt is
 * empty and until then leaves the keys to what is written there.
 */
export type ChatAsking = 'open' | 'held';

const ANSWER_ROWS = 4;

/** One not named, as on a guest's share, is read as Claude Code, but for what it asks (`readAgentAsking`, `readAgentPicker`). */
function screenOf(agent = 'claude-code'): AgentScreen {
  return hasChatOf(agent) ? SCREENS[agent] : { activity: readClaude };
}

/** What the agent is doing, off its screen; none when it is not working. */
export function readAgentActivity(
  rows: readonly string[],
  agent: string | undefined,
): ChatActivity | null {
  return screenOf(agent).activity(rows);
}

/** Whether the agent is back at its prompt, where the chat needs its screen to say so (`AgentScreen.atRest`). */
export function readAgentAtRest(rows: readonly string[], agent: string | undefined): boolean {
  return screenOf(agent).atRest?.(rows) ?? false;
}

/** Why the turn on the screen failed, where only the screen says so (`AgentScreen.failure`). */
export function readAgentFailure(
  rows: readonly string[],
  agent: string | undefined,
): string | null {
  return screenOf(agent).failure?.(rows) ?? null;
}

/** The picker of the agent's question (`AgentScreen.picker`); none while none is drawn, or where it is not read. */
export function readAgentPicker(
  rows: readonly string[],
  agent: string | undefined,
): ChatPicker | null {
  // A guest's share does not name its agent, and no other draws one like it.
  return agent === undefined ? zcodePicker(rows) : (screenOf(agent).picker?.(rows) ?? null);
}

/** What the agent's screen asks (`AgentScreen.asks`, `AgentScreen.holdsQuestion`); none when nothing. */
export function readAgentAsking(rows: readonly string[], agent?: string): ChatAsking | null {
  // A guest's share does not name its agent: any of their questions counts. But
  // "esc to cancel" is at the foot of Antigravity's while it works, and of
  // others' when they ask.
  if (agent === undefined && readAntigravity(rows)) return null;
  const screens = agent === undefined ? Object.values(SCREENS) : [screenOf(agent)];
  if (screens.some(({ holdsQuestion }) => holdsQuestion?.(rows))) return 'held';
  const foot = rows.filter((row) => row.trim() !== '').slice(-ANSWER_ROWS);
  const asked = screens.some(({ asks }) =>
    typeof asks === 'function' ? asks(rows) : foot.some((row) => asks?.test(row)),
  );
  return asked ? 'open' : null;
}
