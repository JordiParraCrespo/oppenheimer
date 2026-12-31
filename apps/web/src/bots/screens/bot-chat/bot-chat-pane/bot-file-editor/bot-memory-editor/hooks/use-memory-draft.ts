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
  draftAfterSave,
  isUnsaved,
  keptMemoryDraft,
  type MemoryAnswer,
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
  readsAnew,
  rebasedDraft,
  removedAsLines,
  savesNothing,
  withoutLines,
} from '../../../lib/memory-draft';
import { useMemorySteps } from './use-memory-steps';

const isTooLong = ({ profile, log }: MemoryRows) =>
  [...profile, ...log].some((row) => row.touched && factOverBy(row.content) > 0);

/**
 * A bot's memory as the person left it: its facts under the lines they
 * changed, kept on this device until they are saved or given up. A save sends
 * those lines alone, all or nothing. When one of their facts changed
 * meanwhile, by the bot or from another tab, the API refuses, the facts are
 * read again, and the person picks whose words stay. What is typed while a
 * save is on its way stays.
 */
export function useMemoryDraft(botId: string, facts: readonly BotMemoryFactEntity[]) {
  const kept = useStoredText(memoryDrafts, botId);
  const { save, saving, lastRead } = useBotMemorySave(botId);
  const reload = useReloadBotMemory();
  const steps = useMemorySteps(botId);
  // From the press, before `saving` has been drawn: a second one sends nothing.
  const sending = useRef(false);
  /** Where the lines saved from here stand, so that a save moves none. */
  const [settled, setSettled] = useState<readonly MemoryPlace[]>([]);
  /**
   * The facts a save was refused over, while the file is open. Until they are
   * read again it is not known which of the lines stood in its way. A read that
   * finds nothing new hands back the same list, so `read` says it was made.
   */
  const [refusal, setRefusal] = useState<{
    over: readonly BotMemoryFactEntity[];
    read: boolean;
  } | null>(null);
  /** The answer to it that is on its way. */
  const [settling, setSettling] = useState<MemoryAnswer | null>(null);
  /** The lines as they are drawn: while a save is refused, one that was taken out and says something else now is there again. */
  const drawn = (text: string) => {
    const lines = readMemoryDraft(text);
    return refusal === null ? lines : removedAsLines(lines, facts);
  };
  const draft = drawn(kept);
  const rows = memoryRows(facts, draft, [...settled, ...draft.placed]);
  const dirty = isUnsaved(draft, facts);
  const tooLong = isTooLong(rows);
  const outdated = refusal === null ? [] : outdatedLines(draft, facts);
  const unread = refusal !== null && !refusal.read && refusal.over === facts;
  const refused = unread ? dirty : outdated.length > 0;
  // It ends with the last line in question, taken back or answered.
  if (refusal !== null && !refused) setRefusal(null);

  // A handler reads the document at its call: drawn earlier, it goes on being
  // the same function while the person types.
  const page = (): MemoryPage => ({ facts, draft: drawn(memoryDrafts.read(botId)) });
  const rowsNow = (): MemoryRows => {
    const now = page();
    return memoryRows(facts, now.draft, [...settled, ...now.draft.placed]);
  };

  const endRefusal = () => {
    setRefusal(null);
    save.reset();
  };

  /** `over` is what the facts say now, where they were just read again. */
  const send = (over = facts, typing: string | null = null) => {
    const { draft: now } = page();
    const sent = memorySave(now, over);
    const nothing = savesNothing(sent) || isTooLong(memoryRows(over, now));
    if (nothing || saving || sending.current) return;
    sending.current = true;
    const settle = memoryDrafts.setter(botId);
    // Settled though the editor closed meanwhile; a conflict is in `refusal`, any other failure in `error`.
    save.mutateAsync({ id: botId, save: sent }).then(
      (saved) => {
        sending.current = false;
        steps.forget();
        setRefusal(null);
        flushSync(() =>
          settle((left) => {
            const typed = readMemoryDraft(left);
            setSettled((places) => [...places, ...typed.placed]);
            return keptMemoryDraft(draftAfterSave(typed, over, saved, sent, typing));
          }),
        );
      },
      (error) => {
        sending.current = false;
        if (!isMemoryConflict(error)) return;
        const refusedOver = { over: lastRead() ?? over, read: false };
        setRefusal(refusedOver);
        // The list says when they could not be read.
        reload(botId).then(
          () => setRefusal((now) => (now === refusedOver ? { ...now, read: true } : now)),
          () => {},
        );
      },
    );
  };

  /**
   * The refusal answered. The facts are read once more, and when one under the
   * person's lines says something they were not shown, or has gone since,
   * nothing is settled: it is drawn, for them to answer that.
   */
  const settleRefusal = async (
    whose: MemoryAnswer,
    answer: (draft: MemoryDraft, now: readonly BotMemoryFactEntity[]) => MemoryDraft,
  ) => {
    if (settling || saving) return null;
    setSettling(whose);
    const now = await reload(botId).catch(() => null);
    setSettling(null);
    if (!now) return null;
    // What was typed while they were read is in it.
    const left = removedAsLines(readMemoryDraft(memoryDrafts.read(botId)), now);
    // One they took out that is gone by now is as they want it.
    const asked = outdatedLines(left, now).filter((id) => !(id in left.removed));
    if (readsAnew(asked, facts, now)) return null;
    steps.change(answer(left, now));
    endRefusal();
    return now;
  };

  return {
    rows,
    page,
    rowsNow,
    change: steps.change,
    undo: steps.undo,
    redo: steps.redo,
    dirty,
    tooLong,
    canSave: dirty && !tooLong && settling === null,
    saving,
    /** `typing` is the line the caret is in: a space at its end is on the way to a word. */
    save: (typing: string | null) => {
      if (!settling) send(facts, typing);
    },
    /** Why the last save did not land, other than what changed meanwhile. */
    error: isMemoryConflict(save.error) ? null : save.error,
    refused,
    /** After a refusal, the person's lines whose facts read differently now or are gone. */
    outdated,
    settling,
    dismissError: save.reset,
    /** An edit like any other, so undo brings it back. */
    discard: () => {
      steps.change(NO_DRAFT);
      endRefusal();
    },
    /** The bot forgot everything: of the draft, only the lines the person added are still about something. */
    cleared: () => {
      const { added, placed } = page().draft;
      steps.change({ ...NO_DRAFT, added, placed });
      endRefusal();
    },
    /** After a refusal: the person's lines over what their facts say now. */
    keepMine: async () => {
      const now = await settleRefusal('mine', (lines, read) =>
        rebasedDraft(lines, read, read, outdatedLines(lines, read)),
      );
      if (now) send(now);
    },
    /** After a refusal: what the facts say now, and the person's other lines still to save. */
    takeNew: () =>
      settleRefusal('new', (lines, read) => withoutLines(lines, outdatedLines(lines, read))),
  };
}
