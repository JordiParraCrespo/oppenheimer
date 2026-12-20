import { Button, IconButton, SettingsListRow } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotSkill } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * A skill the curator (or the person) archived: its command and what it did,
 * the skill it was merged into when there is one, when it was archived, then
 * Restore, which puts it back in use, and delete, which frees its place for
 * good. A restore that fails (no place free) says so under the row.
 */
export function BotArchivedSkillRow({
  botId,
  skill,
  onDelete,
}: {
  botId: string;
  skill: BotSkillEntity;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const restore = useUpdateBotSkill();
  const date = formatMediumDate(skill.archivedAt ?? skill.updatedAt, locale);

  return (
    <>
      <SettingsListRow
        meta={
          skill.mergedInto
            ? t('bots.settings.skills.archived.merged', { into: `/${skill.mergedInto}`, date })
            : t('bots.settings.skills.archived.meta', { date })
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              aria-label={t('bots.settings.skills.archived.restoreNamed', { name: skill.command })}
              pending={restore.isPending}
              pendingLabel={t('bots.settings.skills.archived.restoring')}
              onClick={() => restore.mutate({ id: botId, skillId: skill.id, archived: false })}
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
      {restore.error ? (
        <SettingsListRow>
          <ErrorAlert
            error={restore.error}
            fallback={t('bots.settings.skills.archived.restoreFailed')}
            onDismiss={() => restore.reset()}
          />
        </SettingsListRow>
      ) : null}
    </>
  );
}
