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
  isUnsaved,
  keptMemoryDraft,
  type MemoryDraft,
  type MemoryPage,
  type MemoryPlace,
  type MemoryRows,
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
import { useMemorySteps } from './use-memory-steps';

const isTooLong = ({ profile, log }: MemoryRows) =>
  [...profile, ...log].some((row) => row.touched && factOverBy(row.content) > 0);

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
  const steps = useMemorySteps(botId);
  // From the press, before `saving` has been drawn: a second one sends nothing.
  const sending = useRef(false);
  /** Where the lines saved from here stand, so that a save moves none. */
  const [settled, setSettled] = useState<readonly MemoryPlace[]>([]);
  const rows = memoryRows(facts, draft, [...settled, ...draft.placed]);
  const refused = isMemoryConflict(save.error);

  // A handler reads the document at its call: drawn earlier, it goes on being
  // the same function while the person types.
  const page = (): MemoryPage => ({ facts, draft: readMemoryDraft(memoryDrafts.read(botId)) });
  const rowsNow = (): MemoryRows => {
    const now = page();
    return memoryRows(facts, now.draft, [...settled, ...now.draft.placed]);
  };

  /** `over` is what the facts say now, where they were just read again. */
  const send = (over = facts, typing: string | null = null) => {
    const { draft: now } = page();
    const sent = memorySave(now, over);
    const nothing = savesNothing(sent) || isTooLong(memoryRows(over, now));
    if (nothing || saving || sending.current) return;
    sending.current = true;
    const settle = memoryDrafts.setter(botId);
    const ids = [...sent.changed, ...sent.added, ...sent.removed].map((line) => line.id);
    // Settled though the editor closed meanwhile; a refusal is in `error`.
    save.mutateAsync({ id: botId, save: sent }).then(
      (saved) => {
        sending.current = false;
        steps.forget();
        flushSync(() =>
          settle((kept) => {
            const typed = readMemoryDraft(kept);
            setSettled((places) => [...places, ...typed.placed]);
            return keptMemoryDraft(rebasedDraft(typed, over, saved, ids, typing));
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

  /** The refusal answered, over what the facts say by then; not while they cannot be read, which the list says. */
  const settleRefusal = async (
    answer: (draft: MemoryDraft, now: readonly BotMemoryFactEntity[]) => MemoryDraft,
  ) => {
    const now = await reload(botId).catch(() => null);
    if (!now) return null;
    steps.change(answer(page().draft, now));
    save.reset();
    return now;
  };

  return {
    rows,
    page,
    rowsNow,
    change: steps.change,
    undo: steps.undo,
    redo: steps.redo,
    dirty: isUnsaved(draft, facts),
    tooLong: isTooLong(rows),
    saving,
    /** `typing` is the line the caret is in: a space at its end is on the way to a word. */
    save: (typing: string | null) => send(facts, typing),
    /** Why the last save did not land, other than what the bot changed meanwhile. */
    error: refused ? null : save.error,
    refused,
    /** After a refusal, the person's lines whose facts read differently now or are gone. */
    outdated: refused ? outdatedLines(draft, facts) : [],
    dismissError: save.reset,
    /** An edit like any other, so undo brings it back. */
    discard: () => {
      steps.change(NO_DRAFT);
      save.reset();
    },
    /** The bot forgot everything: of the draft, only the lines the person added are still about something. */
    cleared: () => {
      const { added, placed } = page().draft;
      steps.change({ ...NO_DRAFT, added, placed });
    },
    /** After a refusal: the person's lines over what the bot wrote. */
    keepMine: async () => {
      const now = await settleRefusal((lines, read) =>
        rebasedDraft(lines, read, read, outdatedLines(lines, read)),
      );
      if (now) send(now);
    },
    /** After a refusal: what the bot wrote, and the person's other lines still to save. */
    takeNew: () => settleRefusal((lines, read) => withoutLines(lines, outdatedLines(lines, read))),
  };
}
