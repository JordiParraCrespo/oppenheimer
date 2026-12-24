import { TaskColumnAdd } from '@oppenheimer/design-system-web';
import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import { useTranslation } from 'react-i18next';
import { ColumnComposer } from './column-composer';
import { ColumnMore } from './column-more';
import type { BoardColumn } from './hooks/use-board-cards';
import type { useQuickAdd } from './hooks/use-quick-add';

/** A column's foot: the rest of its cards, then Add task or the composer it opens. */
export function ColumnFoot({
  status,
  column,
  quickAdd,
}: {
  status: TaskStatus;
  column: BoardColumn;
  quickAdd: ReturnType<typeof useQuickAdd>;
}) {
  const { t } = useTranslation();
  return (
    <>
      <ColumnMore column={column} />
      {quickAdd.column === status ? (
        <ColumnComposer
          label={t('tasks.board.quickPlaceholder')}
          placeholder={t('tasks.board.quickPlaceholder')}
          hint={
            quickAdd.filedUnder
              ? t('tasks.board.filedUnder', { name: quickAdd.filedUnder })
              : t('tasks.board.filedAll')
          }
          keys={{ add: t('tasks.board.keyAdd'), cancel: t('tasks.board.keyCancel') }}
          onCancel={quickAdd.close}
          onSubmit={(title) => quickAdd.add(title, status)}
        />
      ) : (
        <TaskColumnAdd onClick={() => quickAdd.open(status)}>
          {t('tasks.board.addTask')}
        </TaskColumnAdd>
      )}
    </>
  );
}
