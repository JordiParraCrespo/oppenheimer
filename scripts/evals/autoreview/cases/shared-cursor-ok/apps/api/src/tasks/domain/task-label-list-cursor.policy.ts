import { type KeysetCursorPolicy, keysetCursorOf } from '@oppenheimer/backend-ddd/paging';
import { TASK_LABEL_SORTS, type TaskLabelSort } from '@oppenheimer/shared';

/**
 * Where a walk down a board's labels stands, as the client holds it: the
 * shared keyset cursor, scoped by the order it was issued for.
 */
export const taskLabelListCursor: KeysetCursorPolicy<TaskLabelSort> = keysetCursorOf(
  TASK_LABEL_SORTS,
  'sort',
);
