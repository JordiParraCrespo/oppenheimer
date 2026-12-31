import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@oppenheimer/design-system-web';
import type { BotSkillEntity, UpdateBotSkillInput } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { skillKind } from '../../../../lib/skill-row';

/** Who may run a skill, and what each choice saves. */
const RUN_BY = {
  both: { userInvocable: true, modelInvocable: true },
  onlyYou: { userInvocable: true, modelInvocable: false },
  onlyBot: { userInvocable: false, modelInvocable: true },
} as const satisfies Record<string, UpdateBotSkillInput>;
type RunBy = keyof typeof RUN_BY;
const RUN_BY_CHOICES = Object.keys(RUN_BY) as RunBy[];

/** A skill's own items in its file's menu, none of them part of its text: each one is saved as it is picked. */
export function BotSkillMenu({
  skill,
  botName,
  busy,
  onChange,
  onDelete,
}: {
  skill: BotSkillEntity;
  botName: string;
  /** A change is on its way. */
  busy: boolean;
  onChange: (change: UpdateBotSkillInput) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('bots.chat.file.skill.runBy.label')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={skillKind(skill) ?? 'both'}
          onValueChange={(next) => onChange(RUN_BY[next as RunBy])}
        >
          {RUN_BY_CHOICES.map((choice) => (
            <DropdownMenuRadioItem key={choice} value={choice} disabled={busy}>
              {t(`bots.chat.file.skill.runBy.${choice}`, { name: botName })}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      {skill.archived ? null : (
        <>
          <DropdownMenuCheckboxItem
            checked={skill.pinned}
            disabled={busy}
            onCheckedChange={(pinned) => onChange({ pinned })}
          >
            {t('bots.chat.file.skill.pin')}
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => onChange({ pinned: false, archived: true })}
          >
            {t('bots.chat.file.skill.archive')}
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem variant="destructive" disabled={busy} onClick={onDelete}>
        {t('bots.chat.file.skill.delete')}
      </DropdownMenuItem>
    </>
  );
}
