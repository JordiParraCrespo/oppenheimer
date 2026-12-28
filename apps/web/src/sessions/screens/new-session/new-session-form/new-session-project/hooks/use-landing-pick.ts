import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRef } from 'react';

/**
 * Apply the project New session lands on, once, when nothing named one: once
 * the lists can answer, that project fills the chips the last visit left
 * empty (`landingFillable`). It decides once, at arrival: a project named by
 * the address or the dialog is `useSearchPick`'s, and nothing after is undone
 * here.
 */
export function useLandingPick<T extends { id: string }>(
  /** The project the chip shows: the remembered one, or Unassigned. */
  landing: string | null,
  items: readonly T[] | undefined,
  /** Whether everything the pick reads has settled; the decision waits for it. */
  ready: boolean,
  /** An address or the dialog named a project, so the landing is not the arrival. */
  named: boolean,
  pick: (item: T) => void,
) {
  // `useOncePer` forgets if a list stops answering; the decision is made once a visit.
  const decided = useRef(false);
  useOncePer(items && ready ? 'arrived' : null, () => {
    if (decided.current || !items) return;
    decided.current = true;
    if (named) return;
    const item = items.find((candidate) => candidate.id === landing);
    if (item) pick(item);
  });
}
