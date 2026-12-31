import { useUnsavedInput } from '@oppenheimer/frontend-core/react';
import { type Dispatch, type SetStateAction, useState } from 'react';

/**
 * The draft of a composer that keeps it in this component alone: what is
 * written and not sent is lost when the screen goes, so while it is not blank
 * a switch of account asks first (`useUnsavedInput`). A draft that
 * outlives the screen per account (`storedTexts`) is not held here: the
 * switch loses nothing there. `initial` is what it opens with.
 */
export function useComposerDraft(initial = ''): [string, Dispatch<SetStateAction<string>>] {
  const [draft, setDraft] = useState(initial);
  useUnsavedInput(draft.trim() !== '');
  return [draft, setDraft];
}
