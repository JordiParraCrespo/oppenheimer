import type { InboxItem } from '@oppenheimer/frontend-consumer';
import {
  useDeleteInboxMark,
  usePutInboxMark,
  usePutInboxMarks,
  useTriageTask,
} from '@oppenheimer/frontend-consumer/react';
import { notifyNotice } from '@oppenheimer/frontend-web';
import { INBOX_MARK_ACTIONS, type InboxMarkActionName } from '../lib/inbox-mark-actions';
import { waitsOnAnswer } from '../lib/inbox-pending';

/** A refused write is the mutation's `error`, which the Inbox draws. */
const noop = () => {};

/**
 * Does an Inbox action (`INBOX_MARK_ACTIONS`) to one item, through its own
 * mark, or to a selection, in one request. `error` is the last write the
 * server refused; the list draws it. An action that also puts a source away
 * (`takesUp`: Delete on a task an agent made) does that too. Done writes the
 * mark and nothing else to a session or an approval still waiting on an
 * answer (`waitsOnAnswer`), from the deck, a row or the bulk bar alike, and
 * once it is stored a notice says the answer is still owed.
 */
export function useInboxMarks() {
  // The stable parts only: the mutation result itself is a new object on
  // every render, and the rows' handlers are built from these.
  const { mutateAsync: put, error: putError, reset: resetPut } = usePutInboxMark();
  const { mutate: clear, error: clearError, reset: resetClear } = useDeleteInboxMark();
  const { mutateAsync: putAll, error: allError, reset: resetAll } = usePutInboxMarks();
  const { mutate: triage, error: triageError, reset: resetTriage } = useTriageTask();

  return {
    error: putError ?? clearError ?? allError ?? triageError,
    dismiss: () => {
      resetPut();
      resetClear();
      resetAll();
      resetTriage();
    },
    apply(action: InboxMarkActionName, target: InboxItem | readonly InboxItem[]) {
      const items = 'key' in target ? [target] : target;
      if (items.length === 0) return;
      const { write, visit, takesUp } = INBOX_MARK_ACTIONS[action];
      const { mark, until } = write(items, new Date());
      // Said once the mark is stored: a refused write puts the card back and
      // its failure shows (the mutation's `error`), so nothing may say it was
      // done. On each write's own promise, not `mutate`'s per-call callbacks,
      // which run for the latest call only when two marks are in flight.
      const waiting =
        action === 'done' ? items.filter((item) => waitsOnAnswer(item) !== null).length : 0;
      const onSuccess = () => {
        if (waiting === 1) notifyNotice('inboxStillWaiting');
        else if (waiting > 1) notifyNotice('inboxStillWaitingSome', { count: String(waiting) });
      };
      if (items.length > 1) {
        putAll({ itemKeys: items.map((item) => item.key), mark, until }).then(onSuccess, noop);
      } else if (mark === null) {
        clear(items[0].key);
      } else {
        put({ itemKey: items[0].key, mark, until }).then(onSuccess, noop);
      }
      for (const item of items) {
        const taskId = takesUp?.(item);
        if (taskId) triage(taskId);
      }
      if (visit) for (const item of items) visit(item);
    },
  };
}
