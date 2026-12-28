import { SettingsListRow, SettingsListRowOpen } from '@oppenheimer/design-system-web';
import { ChevronRight } from '@oppenheimer/design-system-web/icons';
import type { BotBuiltInSkillText } from '@oppenheimer/shared/schemas/bot-skill';
import { useTranslation } from 'react-i18next';
import { skillKind } from '../../../lib/skill-row';

/**
 * One skill Oppenheimer gives every bot: its command and what it does, a tag
 * when only one side runs it. The row opens it to read; there is no edit or
 * delete.
 */
export function BotBuiltInSkillRow({
  skill,
  onView,
}: {
  skill: BotBuiltInSkillText;
  onView: () => void;
}) {
  const { t } = useTranslation();
  const kind = skillKind(skill);

  return (
    <SettingsListRow
      meta={t('bots.settings.skills.builtIn.meta')}
      kind={kind ? t(`bots.settings.skills.${kind}`) : undefined}
      actions={<ChevronRight aria-hidden className="size-4 text-fg-subtle" />}
    >
      <SettingsListRowOpen className="font-mono" onClick={onView}>
        /{skill.name}
      </SettingsListRowOpen>
      <span className="text-fg-muted"> · {skill.description}</span>
    </SettingsListRow>
  );
}
