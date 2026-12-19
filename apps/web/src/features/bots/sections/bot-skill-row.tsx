import { IconButton, SettingsListRow } from '@oppenheimer/design-system-web';
import { Pencil, Pin, X } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { skillRowModel } from '@/features/bots/lib/skill-row';

/**
 * One skill: its command in mono and what it does, who saved it and when, a
 * tag when only the person or only the bot runs it, then pin, edit and
 * delete. A pinned skill is kept out of the curator's tidying: its meta says
 * Pinned, and the pin is pressed while it is.
 */
export function BotSkillRow({
  skill,
  pinning,
  onPin,
  onEdit,
  onDelete,
}: {
  skill: BotSkillEntity;
  /** A pin or unpin of this skill is on its way. */
  pinning: boolean;
  onPin: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const row = skillRowModel(skill);

  return (
    <SettingsListRow
      meta={[
        t(`bots.settings.skills.${row.meta}`, { date: formatMediumDate(skill.updatedAt, locale) }),
        skill.pinned ? t('bots.settings.skills.pinned') : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      kind={row.kind ? t(`bots.settings.skills.${row.kind}`) : undefined}
      actions={
        <>
          <IconButton
            variant="quiet"
            size="sm"
            aria-pressed={skill.pinned}
            aria-label={t(
              skill.pinned ? 'bots.settings.skills.unpin' : 'bots.settings.skills.pin',
              {
                name: skill.command,
              },
            )}
            title={t(skill.pinned ? 'bots.settings.skills.unpin' : 'bots.settings.skills.pin', {
              name: skill.command,
            })}
            disabled={pinning}
            onClick={onPin}
          >
            <Pin className={skill.pinned ? 'text-fg' : undefined} />
          </IconButton>
          <IconButton
            variant="quiet"
            size="sm"
            aria-label={t('bots.settings.skills.edit', { name: skill.command })}
            onClick={onEdit}
          >
            <Pencil />
          </IconButton>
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
      <span className="font-mono">{skill.command}</span>
      <span className="text-fg-muted"> · {skill.description}</span>
    </SettingsListRow>
  );
}
