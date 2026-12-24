import { dragIgnore, IconButton } from '@oppenheimer/design-system-web';
import { Play, X } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { TodoMove } from './todo-move';

/**
 * What an open row offers: Move, unless its deadline holds it on this day (no
 * `onMove`), Remove, and Start session.
 */
export function TodoActions({
  title,
  today,
  onMove,
  onRemove,
  onStart,
}: {
  title: string;
  today: string;
  onMove?: (day: string) => void;
  onRemove: () => void;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {onMove ? <TodoMove title={title} today={today} onMove={onMove} /> : null}
      <IconButton
        {...dragIgnore}
        type="button"
        size="sm"
        aria-label={t('tasks.todo.remove', { title })}
        title={t('tasks.todo.removeTitle')}
        onClick={onRemove}
      >
        <X />
      </IconButton>
      <IconButton
        {...dragIgnore}
        type="button"
        size="sm"
        aria-label={t('tasks.todo.startSession', { title })}
        title={t('tasks.dialog.startSession')}
        onClick={onStart}
      >
        <Play />
      </IconButton>
    </>
  );
}
