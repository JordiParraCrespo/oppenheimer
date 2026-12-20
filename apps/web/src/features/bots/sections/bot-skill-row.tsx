import { IconButton, SettingsListRow } from '@oppenheimer/design-system-web';
import { Pencil, Pin, X } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotSkill } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { skillRowModel } from '@/features/bots/lib/skill-row';

/**
 * One skill: its command in mono and what it does, who saved it and when, a
 * tag when only the person or only the bot runs it, then pin, edit and
 * delete. A pinned skill is kept out of the curator's tidying: its meta says
 * Pinned, and the pin is pressed. The pin flips at once and goes back, with
 * the failure under the row, if the write fails. A skill the person wrote
 * last has no pin: tidying never touches it.
 */
export function BotSkillRow({
  botId,
  skill,
  onEdit,
  onDelete,
}: {
  botId: string;
  skill: BotSkillEntity;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const row = skillRowModel(skill);
  const pin = useUpdateBotSkill();
  const pinned = pin.isPending ? (pin.variables?.pinned ?? skill.pinned) : skill.pinned;
  const pinLabel = t(pinned ? 'bots.settings.skills.unpin' : 'bots.settings.skills.pin', {
    name: skill.command,
  });

  return (
    <>
      <SettingsListRow
        meta={[
          t(`bots.settings.skills.${row.meta}`, {
            date: formatMediumDate(skill.updatedAt, locale),
          }),
          pinned ? t('bots.settings.skills.pinned') : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        kind={row.kind ? t(`bots.settings.skills.${row.kind}`) : undefined}
        actions={
          <>
            {skill.source === 'bot' ? (
              <IconButton
                variant="quiet"
                size="sm"
                aria-pressed={pinned}
                aria-busy={pin.isPending}
                aria-label={pinLabel}
                title={pinLabel}
                onClick={() => pin.mutate({ id: botId, skillId: skill.id, pinned: !pinned })}
              >
                <Pin className={pinned ? 'text-fg' : undefined} />
              </IconButton>
            ) : null}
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
      {pin.error ? (
        <SettingsListRow>
          <ErrorAlert
            error={pin.error}
            fallback={t('bots.settings.skills.updateFailed')}
            onDismiss={() => pin.reset()}
          />
        </SettingsListRow>
      ) : null}
    </>
  );
}
