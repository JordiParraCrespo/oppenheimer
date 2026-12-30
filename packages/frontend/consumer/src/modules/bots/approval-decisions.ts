import type { BotApprovalDecision } from '@oppenheimer/shared/schemas/bot';

/**
 * How a Needs input card draws each decision the API offers it, on the web
 * and the phone, in the order it was given: its label, its key and, for the
 * phone's buttons, its `variant` (Codex's approval keys: `y` yes, `p` for the prefix, here the call's subject, `a` always,
 * `n` no, `c` cancel, here stop). `deny` asks for a note before it answers;
 * every other decision answers at once.
 */
export interface ApprovalDecisionLook {
  decision: BotApprovalDecision;
  /** A key under `bots.chat.approval`. */
  label: 'approve' | 'approveOnce' | 'alwaysFor' | 'always' | 'deny' | 'stop';
  variant: 'primary' | 'secondary' | 'ghost';
  /** The key that picks it, as `KeyboardEvent.key` reads it. */
  shortcut: string;
  /** A key under `bots.chat.approval` saying what follows, for a no. */
  hint: 'denyHint' | 'stopHint' | null;
}

const LOOKS: Record<BotApprovalDecision, Omit<ApprovalDecisionLook, 'decision' | 'label'>> = {
  approve: { variant: 'primary', shortcut: 'y', hint: null },
  approve_for_subject: { variant: 'secondary', shortcut: 'p', hint: null },
  approve_always: { variant: 'secondary', shortcut: 'a', hint: null },
  deny: { variant: 'secondary', shortcut: 'n', hint: 'denyHint' },
  stop: { variant: 'ghost', shortcut: 'c', hint: 'stopHint' },
};

/** Each decision's label, by key under `bots.chat.approval`. */
const LABELS: Record<BotApprovalDecision, ApprovalDecisionLook['label']> = {
  approve: 'approve',
  approve_for_subject: 'alwaysFor',
  approve_always: 'always',
  deny: 'deny',
  stop: 'stop',
};

/**
 * The card's choices: exactly the decisions the API offered, in its order.
 * A plain yes says "once" when a wider yes stands beside it.
 */
export function approvalDecisionLooks(
  decisions: readonly BotApprovalDecision[],
): ApprovalDecisionLook[] {
  const wider = decisions.some(
    (decision) => decision === 'approve_for_subject' || decision === 'approve_always',
  );
  return decisions.map((decision) => ({
    decision,
    label: decision === 'approve' && wider ? 'approveOnce' : LABELS[decision],
    ...LOOKS[decision],
  }));
}
