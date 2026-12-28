import { Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * What stands for the project field while it has no name to show: the picked
 * project failed to load, is on its way, or none is picked.
 */
export function ProjectPlaceholder({ unread }: { unread: 'failed' | 'pending' | null }) {
  const { t } = useTranslation();
  if (unread === 'failed') return t('common.projectPicker.unread');
  if (unread === 'pending') return <Skeleton shape="sm" className="h-3 w-24" />;
  return t('automations.editor.chooseProject');
}
