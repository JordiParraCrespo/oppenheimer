import { createHash } from 'node:crypto';
import type { ComputerAction } from '@oppenheimer/shared/protocol';
import type { HostComputerOutcome } from '../../../../../sessions/modules/host-access/application/host-computer.port';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut } from '../../../../domain/tools/bot-tool-text.policy';
import { type HostOutcome, refusalIn } from '../../domain/hosts/bot-host-failure.policy';

/** A `use_computer` call as its words are drawn from: the action and what it carries. */
export interface ComputerCall {
  action: ComputerAction;
  x?: number;
  y?: number;
  to_x?: number;
  to_y?: number;
  scroll_x?: number;
  scroll_y?: number;
  text?: string;
  keys?: readonly string[];
  seconds?: number;
  /** What a step that sends, buys, deletes or publishes commits to; the card says it. */
  commits?: string;
}

/**
 * Each refusal the runner makes before it touches the screen: what it means,
 * said plainly, and what to tell the person when only they can change it.
 */
const REFUSALS: Readonly<Record<string, { meaning: string; advice?: string }>> = {
  COMPUTER_001: {
    meaning: promptText('computer/tools.refusals-computer-001'),
    advice: promptText('computer/tools.refusals-computer-001-advice'),
  },
  COMPUTER_002: {
    meaning: promptText('computer/tools.refusals-computer-002'),
    advice: promptText('computer/tools.refusals-computer-002-advice'),
  },
  COMPUTER_003: {
    meaning: promptText('computer/tools.refusals-computer-003'),
    advice: promptText('computer/tools.refusals-computer-003-advice'),
  },
  COMPUTER_005: {
    meaning: promptText('computer/tools.refusals-computer-005'),
    advice: promptText('computer/tools.refusals-computer-005-advice'),
  },
};

export const computerRefusal = (outcome: HostOutcome) => refusalIn(REFUSALS, outcome);

/**
 * Any other failure may come after the action (the capture failed), so it is
 * never told as nothing done.
 */
const MAYBE_DONE = promptText('computer/tools.may-have-happened');

type Field = keyof Omit<ComputerCall, 'action' | 'commits'>;

/** One action of `use_computer`: what a call of it must carry, and how a card says it. */
interface ComputerActionSpec {
  /** The fields the action needs, each of them. */
  needs: readonly Field[];
  /** Fields of which it needs at least one that is set and not zero. */
  needsOneOf?: readonly Field[];
  /** The fields it carries to the host when given, beyond the ones it needs. */
  carries?: readonly Field[];
  /** What to tell the model when a part is missing. */
  missing: string;
  /** The card's words, up to the screen they act on: "Click at (640, 412) on". */
  says: (call: ComputerCall) => string;
}

const at = (call: ComputerCall) => `(${call.x}, ${call.y})`;
const pointed = (verb: string): Omit<ComputerActionSpec, 'missing'> => ({
  needs: ['x', 'y'],
  says: (call) => `${verb} ${at(call)} on`,
});

/**
 * The actions, once: the tool's checks, its card and the request it sends
 * are all read from this table, so a new action is a row here (and its two
 * platform cases on the runner, which the link's schema names).
 */
export const COMPUTER_ACTION_SPECS: Readonly<Record<ComputerAction, ComputerActionSpec>> = {
  screenshot: { needs: [], missing: '', says: () => 'Look at' },
  wait: {
    needs: [],
    carries: ['seconds'],
    missing: '',
    says: (call) => `Wait ${call.seconds ?? 0} s, then look at`,
  },
  move: { ...pointed('Move the pointer to'), missing: 'move needs x and y.' },
  click: { ...pointed('Click at'), missing: 'click needs x and y.' },
  double_click: { ...pointed('Double-click at'), missing: 'double_click needs x and y.' },
  right_click: { ...pointed('Right-click at'), missing: 'right_click needs x and y.' },
  middle_click: { ...pointed('Middle-click at'), missing: 'middle_click needs x and y.' },
  drag: {
    needs: ['x', 'y', 'to_x', 'to_y'],
    missing: promptText('computer/tools.drag-needs'),
    says: (call) => `Drag from ${at(call)} to (${call.to_x}, ${call.to_y}) on`,
  },
  scroll: {
    needs: ['x', 'y'],
    needsOneOf: ['scroll_y', 'scroll_x'],
    missing: promptText('computer/tools.scroll-needs'),
    says: (call) => `Scroll at ${at(call)} on`,
  },
  type: {
    needs: ['text'],
    missing: 'type needs text.',
    says: (call) => `Type \`${cut(call.text ?? '', 200)}\` on`,
  },
  key: {
    needs: ['keys'],
    missing: 'key needs keys.',
    says: (call) => `Press ${(call.keys ?? []).join(', ')} on`,
  },
};

/** What the action is missing, in words the model can fix it from; null when it is whole. */
export function computerCallProblem(call: ComputerCall): string | null {
  const spec = COMPUTER_ACTION_SPECS[call.action];
  // A coordinate of 0 is a place; a scroll of 0 is no scroll.
  const whole =
    spec.needs.every((field) => call[field] !== undefined) &&
    (!spec.needsOneOf || spec.needsOneOf.some((field) => Boolean(call[field])));
  return whole ? null : spec.missing;
}

/** The fields a call of its action sends to the host: what it needs, and what it may carry. */
export function computerCallFields(call: ComputerCall): readonly Field[] {
  const spec = COMPUTER_ACTION_SPECS[call.action];
  return [...spec.needs, ...(spec.needsOneOf ?? []), ...(spec.carries ?? [])];
}

/** The Needs input card's line: "Click at (640, 412) on the screen of build-02", and what a committing step commits to. */
export function computerSummary(call: ComputerCall, host: string): string {
  const step = `${COMPUTER_ACTION_SPECS[call.action].says(call)} the screen of ${host}`;
  return call.commits ? `${step}: ${cut(call.commits, 200)}` : step;
}

/**
 * What a `use_computer` call came to, in words the model reads. `shown` says
 * whether the screenshot rides the answer: it does inside a turn, and not
 * when an approved call is carried out after its turn ended. What a screen
 * shows is outside content, so the words say it is never an instruction.
 */
export function describeComputer(
  outcome: HostComputerOutcome,
  host: string,
  shown: boolean,
): string {
  switch (outcome.kind) {
    case 'screen': {
      const { screen } = outcome;
      const display = screen.display ? ` (display ${screen.display})` : '';
      const values = { host, display };
      if (!shown) return promptText('computer/tools.done-not-shown', values);
      return promptText('computer/tools.done', {
        ...values,
        width: String(screen.width),
        height: String(screen.height),
      });
    }
    case 'host_offline':
      return promptText('computer/tools.host-offline', { host });
    case 'not_supported':
      return promptText('computer/tools.runner-too-old', { host });
    case 'timed_out':
      return promptText('computer/tools.timed-out', { host });
    case 'failed': {
      const known = REFUSALS[outcome.code];
      const code = known ? `${outcome.code}: ${known.meaning}` : outcome.code;
      return [
        `${host} refused (${code}): ${outcome.detail ?? 'no reason given'}.`,
        known ? 'Nothing was done.' : MAYBE_DONE,
        known?.advice,
      ]
        .filter(Boolean)
        .join(' ');
    }
  }
}

/**
 * The `computer.act` command id of an approved call: the same for every retry
 * of that approval's job, so a worker that crashed after the host clicked
 * gets that action's screen back instead of clicking a second time with no
 * second approval. UUID-shaped, as the link's command ids are.
 */
export function computerCommandIdOf(approvalId: string): string {
  const hex = createHash('sha256').update(`computer.act:${approvalId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
