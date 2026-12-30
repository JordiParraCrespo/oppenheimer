import { useGlobalEvent } from '@oppenheimer/design-system-web';
import type { ApprovalDecisionLook } from '@oppenheimer/frontend-consumer';
import { inField } from '@oppenheimer/frontend-web';
import type { BotApprovalDecision } from '@oppenheimer/shared/schemas/bot';
import type { RefObject } from 'react';
import { decisionForKey } from '../lib/approval-decisions';

/** Where the card's keys are heard: anywhere on the bot's own page, or on the card alone beside a session. */
export const APPROVAL_KEYS_FROM = ['page', 'card'] as const;
export type ApprovalKeysFrom = (typeof APPROVAL_KEYS_FROM)[number];

/**
 * The card's keys (`y`, `p`, `a`, `n`, `c`, as each row's tile shows): a bare
 * press anywhere but a field picks that decision, or, beside a session, where
 * the rest of the screen is the session's, only one pressed inside the card's
 * `within`. Off while `enabled` is false (a request in flight, the note open).
 */
export function useApprovalShortcuts(
  looks: readonly ApprovalDecisionLook[],
  enabled: boolean,
  within: RefObject<HTMLElement | null> | null,
  onDecide: (decision: BotApprovalDecision) => void,
): void {
  const press = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
    if (within && !(event.target instanceof Node && within.current?.contains(event.target))) {
      return;
    }
    const decision = decisionForKey(looks, {
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      inField: inField(event.target),
    });
    if (!decision) return;
    event.preventDefault();
    onDecide(decision);
  };
  useGlobalEvent('document', 'keydown', enabled ? press : null);
}
