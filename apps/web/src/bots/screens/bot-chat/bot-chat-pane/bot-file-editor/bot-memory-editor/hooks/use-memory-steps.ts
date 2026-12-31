import { useRef } from 'react';
import { keptMemoryDraft, type MemoryDraft, memoryDrafts } from '../../../lib/memory-draft';

/** The drafts before and after the one on screen, and what the last step was, which more of the same joins. */
interface Steps {
  undo: string[];
  redo: string[];
  last: string | null;
}
const NO_STEPS: Steps = { undo: [], redo: [], last: null };

/** Changes to a bot's memory draft, each a step that undo takes back while its file is open. */
export function useMemorySteps(botId: string) {
  const steps = useRef(NO_STEPS);

  return {
    /** One step, unless it goes on with the one before (`step`: the same word of the same line). */
    change: (next: MemoryDraft, step: string | null = null) => {
      const { undo, last } = steps.current;
      const goesOn = step !== null && step === last;
      steps.current = {
        undo: goesOn ? undo : [...undo, memoryDrafts.read(botId)],
        redo: [],
        last: step,
      };
      memoryDrafts.write(botId, keptMemoryDraft(next));
    },
    undo: () => {
      const { undo, redo } = steps.current;
      const before = undo.at(-1);
      if (before === undefined) return;
      const now = memoryDrafts.read(botId);
      steps.current = { undo: undo.slice(0, -1), redo: [...redo, now], last: null };
      memoryDrafts.write(botId, before);
    },
    redo: () => {
      const { undo, redo } = steps.current;
      const after = redo.at(-1);
      if (after === undefined) return;
      const now = memoryDrafts.read(botId);
      steps.current = { undo: [...undo, now], redo: redo.slice(0, -1), last: null };
      memoryDrafts.write(botId, after);
    },
    /** After a save: older steps are over facts that are not there any more. */
    forget: () => {
      steps.current = NO_STEPS;
    },
  };
}
