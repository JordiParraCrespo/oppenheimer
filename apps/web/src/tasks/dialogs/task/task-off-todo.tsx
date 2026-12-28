import { Button } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** Beside the TODO day: Remove from TODO, or that the task is off it already. */
export function TaskOffTodo({ off, onRemove }: { off: boolean; onRemove: () => void }) {
  const { t } = useTranslation();
  if (off) return <span className="text-sm text-fg-muted">{t('tasks.dialog.offTodo')}</span>;
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
      {t('tasks.todo.removeTitle')}
    </Button>
  );
}
