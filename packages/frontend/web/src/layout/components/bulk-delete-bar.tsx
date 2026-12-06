import { Button, IconButton, TaskSelectionBar } from '@oppenheimer/design-system-web';
import { Trash2, X } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import type { MultiSelection } from '../hooks/use-multi-selection';

/**
 * The bar at the foot of a grid while cards are picked for a delete: how many,
 * Select all (or none), Delete and the way out. It draws only while anything
 * is picked. Projects and Artifacts share it, so every bulk delete reads and
 * answers the same; the feature names what is picked and opens its dialog.
 */
export function BulkDeleteBar({
  selection,
  label,
  count,
  onDelete,
}: {
  selection: MultiSelection;
  /** The toolbar's name: "Selected projects". */
  label: string;
  /** "3 selected". */
  count: string;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  if (!selection.any) return null;
  return (
    <TaskSelectionBar aria-label={label} count={count}>
      <Button size="sm" variant="ghost" onClick={selection.toggleAll}>
        {selection.all ? t('common.selection.selectNone') : t('common.selection.selectAll')}
      </Button>
      <IconButton
        size="sm"
        variant="quiet"
        aria-label={t('common.selection.delete')}
        title={t('common.selection.delete')}
        onClick={onDelete}
      >
        <Trash2 />
      </IconButton>
      <IconButton
        size="sm"
        variant="quiet"
        aria-label={t('common.selection.clear')}
        title={t('common.selection.clear')}
        onClick={selection.clear}
      >
        <X />
      </IconButton>
    </TaskSelectionBar>
  );
}
