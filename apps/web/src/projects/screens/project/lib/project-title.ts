import { AppError } from '@oppenheimer/frontend-core';
import type { TFunction } from 'i18next';

/**
 * A project page's title: the project's name, `…` while it is on its way, and
 * said when it failed. Empty for a project that is gone: the overview below
 * says that, and offers Retry for the rest.
 */
export function projectTitle(
  read: {
    data?: { name: string; isUnassigned: boolean };
    error: Error | null;
    isError: boolean;
  },
  t: TFunction,
): string {
  if (read.data) return read.data.isUnassigned ? t('projects.unassigned') : read.data.name;
  if (read.error instanceof AppError && read.error.status === 404) return '';
  return read.isError ? t('common.projectPicker.unread') : '…';
}
