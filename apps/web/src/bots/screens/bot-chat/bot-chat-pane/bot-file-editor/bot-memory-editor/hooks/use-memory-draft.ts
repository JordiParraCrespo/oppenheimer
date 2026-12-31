import {
  type BotMemoryFactEntity,
  factOverBy,
  isMemoryConflict,
} from '@oppenheimer/frontend-consumer';
import { useBotMemorySave, useReloadBotMemory } from '@oppenheimer/frontend-consumer/react';
import { useStoredText } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  keptMemoryDraft,
  type MemoryDraft,
  type MemoryPage,
  type MemoryPlace,
  memoryDrafts,
  memoryRows,
  memorySave,
  NO_DRAFT,
  outdatedLines,
  readMemoryDraft,
  rebasedDraft,
  savesNothing,
  withoutLines,
} from '../../../lib/memory-draft';

/** The drafts before and after the one on screen, and what the last step was, which more of the same joins. */
interface Steps {
  undo: string[];
  redo: string[];
  last: string | null;
}
const NO_STEPS: Steps = { undo: [], redo: [], last: null };

/**
 * A bot's memory as the person left it: its facts under the lines they
 * changed, kept on this device until they are saved or given up. A save sends
 * those lines alone, all or nothing. When the bot changed one of them
 * meanwhile the API refuses, the facts are read again, and the person picks
 * whose words stay. What is typed while a save is on its way stays.
 */
export function useMemoryDraft(botId: string, facts: readonly BotMemoryFactEntity[]) {
  const draft = readMemoryDraft(useStoredText(memoryDrafts, botId));
  const { save, saving } = useBotMemorySave(botId);
  const reload = useReloadBotMemory();
  // From the press, before `isPending` has been drawn: a second one sends nothing.
  const sending = useRef(false);
  const steps = useRef(NO_STEPS);
  /** Where the lines saved from here stand, so that a save moves none. */
  const [settled, setSettled] = useState<readonly MemoryPlace[]>([]);
  const rows = memoryRows(facts, draft, [...settled, ...draft.placed]);
  const over = [...rows.profile, ...rows.log].some(
    (row) => row.touched && factOverBy(row.content) > 0,
  );
  const outdated = outdatedLines(draft, facts);

  /** The document at this moment, which a handler drawn earlier has to read afresh. */
  const page = (): MemoryPage => ({ facts, draft: readMemoryDraft(memoryDrafts.read(botId)) });

  /** One step of undo, unless it goes on with the one before (`step`: the same word of the same line). */
  const change = (next: MemoryDraft, step: string | null = null) => {
    const { undo, last } = steps.current;
    const goesOn = step !== null && step === last;
    steps.current = {
      undo: goesOn ? undo : [...undo, memoryDrafts.read(botId)],
      redo: [],
      last: step,
    };
    memoryDrafts.write(botId, keptMemoryDraft(next));
  };

  const undoStep = () => {
    const { undo, redo } = steps.current;
    const back = undo.at(-1);
    if (back === undefined) return;
    steps.current = {
      undo: undo.slice(0, -1),
      redo: [...redo, memoryDrafts.read(botId)],
      last: null,
    };
    memoryDrafts.write(botId, back);
  };

  const redoStep = () => {
    const { undo, redo } = steps.current;
    const again = redo.at(-1);
    if (again === undefined) return;
    steps.current = {
      undo: [...undo, memoryDrafts.read(botId)],
      redo: redo.slice(0, -1),
      last: null,
    };
    memoryDrafts.write(botId, again);
  };

  const send = () => {
    const sent = memorySave(page().draft, facts);
    if (savesNothing(sent) || over || saving || sending.current) return;
    sending.current = true;
    const settle = memoryDrafts.setter(botId);
    const ids = [...sent.changed, ...sent.added, ...sent.removed].map((line) => line.id);
    // Settled though the editor closed meanwhile; a refusal is in `error`.
    save.mutateAsync({ id: botId, save: sent }).then(
      (saved) => {
        sending.current = false;
        // Older steps are over facts that are not there any more.
        steps.current = NO_STEPS;
        flushSync(() =>
          settle((kept) => {
            const typed = readMemoryDraft(kept);
            setSettled((places) => [...places, ...typed.placed]);
            return keptMemoryDraft(rebasedDraft(typed, facts, saved, ids));
          }),
        );
      },
      (error) => {
        sending.current = false;
        // The list says when it could not be read; what was typed stays either way.
        if (isMemoryConflict(error)) reload(botId).catch(() => {});
      },
    );
  };

  return {
    rows,
    page,
    change,
    undoStep,
    redoStep,
    dirty: !savesNothing(memorySave(draft, facts)),
    over,
    saving,
    save: send,
    /** Why the last save did not land, other than what the bot changed meanwhile. */
    error: isMemoryConflict(save.error) ? null : save.error,
    /** How many of the person's lines the bot changed or forgot since they were read; null while no save was refused for it. */
    conflict: isMemoryConflict(save.error) ? outdated.length : null,
    dismissError: save.reset,
    /** An edit like any other, so undo brings it back. */
    discard: () => {
      change(NO_DRAFT);
      save.reset();
    },
    /** After a refusal: the person's lines over what the bot wrote. */
    keepMine: () => {
      change(rebasedDraft(draft, facts, facts, outdated));
      send();
    },
    /** After a refusal: what the bot wrote, and the person's other lines still to save. */
    takeNew: () => {
      change(withoutLines(draft, outdated));
      save.reset();
    },
  };
}
