import { useGlobalEvent } from '@oppenheimer/design-system-web';
import type { ApprovalDecisionLook } from '@oppenheimer/frontend-consumer';
import { inField } from '@oppenheimer/frontend-web';
import type { BotApprovalDecision } from '@oppenheimer/shared/schemas/bot';
import { decisionForKey } from '../lib/approval-decisions';

/**
 * The card's keys (`y`, `p`, `a`, `n`, `c`, as each button shows): a bare
 * press anywhere but a field picks that decision. Off while `enabled` is
 * false (a request in flight, the note open).
 */
export function useApprovalShortcuts(
  looks: readonly ApprovalDecisionLook[],
  enabled: boolean,
  onDecide: (decision: BotApprovalDecision) => void,
): void {
  const press = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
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
