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
import { qwenAtRest, qwenFailure, readQwen } from './agent-activity-qwen';

/** What the console reads off one agent's screen, given as its rows top to bottom. */
interface AgentScreen {
  /** What it is doing; none when it is not working. */
  activity: (rows: readonly string[]) => ChatActivity | null;
  /**
   * Whether it is back at its prompt, for one whose transcript can leave a turn
   * open: stopped before its first word, killed in the middle of one, or failed
   * (Qwen Code). Absent for an agent whose transcript says so itself.
   */
  atRest?: (rows: readonly string[]) => boolean;
  /** Why the turn on the screen failed, for an agent whose transcript does not say. */
  failure?: (rows: readonly string[]) => string | null;
  /**
   * How it says, on the last rows, that the next keys answer a question of its
   * own: a permission, a choice, a folder to trust, a sign-in, a menu left open.
   * A message typed then is lost, and its Enter takes whatever the cursor is
   * on, a permission's "Yes" included. Absent: never read as asking, where it is named.
   */
  asks?: RegExp;
  /** Whether a question waits to open until its prompt is empty, for one that holds it back. */
  holdsQuestion?: (rows: readonly string[]) => boolean;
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
  // Not watched for what they draw: read as Claude Code, as an unknown agent is.
  zcode: { activity: readClaude },
  hermes: { activity: readClaude },
};

/**
 * A question of the agent's own that its screen ends on: `open`, which takes
 * the next key as its answer, or `held`, which opens as soon as its prompt is
 * empty and until then leaves the keys to what is written there.
 */
export type ChatAsking = 'open' | 'held';

const ANSWER_ROWS = 4;

/** One not named, as on a guest's share, is read as Claude Code, but for what it asks (`readAgentAsking`). */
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

/** Whether the agent is back at its prompt, where only its screen says so (`AgentScreen.atRest`). */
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

/** What the agent's screen asks (`AgentScreen.asks`, `AgentScreen.holdsQuestion`); none when nothing. */
export function readAgentAsking(rows: readonly string[], agent?: string): ChatAsking | null {
  // A guest's share does not name its agent: any of their questions counts. But
  // "esc to cancel" is at the foot of Antigravity's while it works, and of
  // others' when they ask.
  if (agent === undefined && readAntigravity(rows)) return null;
  const screens = agent === undefined ? Object.values(SCREENS) : [screenOf(agent)];
  if (screens.some(({ holdsQuestion }) => holdsQuestion?.(rows))) return 'held';
  const foot = rows.filter((row) => row.trim() !== '').slice(-ANSWER_ROWS);
  const asked = screens.some(({ asks }) => asks && foot.some((row) => asks.test(row)));
  return asked ? 'open' : null;
}
