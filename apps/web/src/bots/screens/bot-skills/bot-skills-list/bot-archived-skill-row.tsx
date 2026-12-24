import { Button, IconButton, SettingsListRow } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * A skill the curator (or the person) archived: its command and what it did,
 * when it was archived, then Restore, which puts it back in use, and delete,
 * which frees its place for good.
 */
export function BotArchivedSkillRow({
  skill,
  restoring,
  onRestore,
  onDelete,
}: {
  skill: BotSkillEntity;
  /** Its restore is on its way. */
  restoring: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();

  return (
    <SettingsListRow
      meta={t('bots.settings.skills.archived.meta', {
        date: formatMediumDate(skill.archivedAt ?? skill.updatedAt, locale),
      })}
      actions={
        <>
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('bots.settings.skills.archived.restoreNamed', { name: skill.command })}
            pending={restoring}
            pendingLabel={t('bots.settings.skills.archived.restoring')}
            onClick={onRestore}
          >
            {t('bots.settings.skills.archived.restore')}
          </Button>
          <IconButton
            variant="quiet"
            size="sm"
            aria-label={t('bots.settings.skills.delete', { name: skill.command })}
            onClick={onDelete}
          >
            <X />
          </IconButton>
        </>
      }
    >
      <span className="font-mono text-fg-muted">{skill.command}</span>
      <span className="text-fg-subtle"> · {skill.description}</span>
    </SettingsListRow>
  );
}
