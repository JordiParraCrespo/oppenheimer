import { createContext, useContext, useState } from 'react';

/** Which parents have folded their children away, and the toggle for one. */
export interface FoldedChildren {
  folded: ReadonlySet<string>;
  setOpen: (parentId: string, open: boolean) => void;
}

/**
 * The sidebar's folds over child sessions, owned by the sidebar's body so the
 * order a Shift-click spans and the rows drawn read the same folds. Open by
 * default and forgotten with the sidebar: a child is work in flight, worth
 * seeing when it starts.
 */
export const FoldedChildrenContext = createContext<FoldedChildren | null>(null);

/** The folds, for the sidebar body that provides them. */
export function useFoldedChildrenState(): FoldedChildren {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  return {
    folded,
    setOpen: (parentId, open) =>
      setFolded((current) => {
        if (current.has(parentId) !== open) return current;
        const changed = new Set(current);
        if (open) changed.delete(parentId);
        else changed.add(parentId);
        return changed;
      }),
  };
}

/** The folds, for a group's rows. */
export function useFoldedChildren(): FoldedChildren {
  const folds = useContext(FoldedChildrenContext);
  if (!folds) throw new Error('Session rows need the sidebar’s FoldedChildrenContext.');
  return folds;
}
