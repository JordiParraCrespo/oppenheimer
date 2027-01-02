import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@oppenheimer/design-system-web';
import type { UpdateBotSkillInput } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { SKILL_RUN_BY, type SkillRunBy, skillKind } from '../../../../lib/skill-row';
import type { useSkillCare } from './hooks/use-skill-care';

/** What each choice of who runs a skill saves. */
const RUN_BY = {
  both: { userInvocable: true, modelInvocable: true },
  onlyYou: { userInvocable: true, modelInvocable: false },
  onlyBot: { userInvocable: false, modelInvocable: true },
} as const satisfies Record<SkillRunBy, UpdateBotSkillInput>;

/** A skill's own items in its file's menu, none of them part of its text: each one is saved as it is picked. */
export function BotSkillMenu({
  archived,
  botName,
  care,
  unsaved,
  onDelete,
}: {
  archived: boolean;
  botName: string;
  care: ReturnType<typeof useSkillCare>;
  /** There are changes to save: an archived skill has no row that would lead back to them. */
  unsaved: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('bots.chat.file.skill.runBy.label')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={skillKind(care) ?? 'both'}
          onValueChange={(next) => care.change(RUN_BY[next as SkillRunBy])}
        >
          {SKILL_RUN_BY.map((choice) => (
            <DropdownMenuRadioItem key={choice} value={choice} disabled={care.busy}>
              {t(`bots.chat.file.skill.runBy.${choice}`, { name: botName })}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      {archived ? null : (
        <>
          <DropdownMenuCheckboxItem
            checked={care.pinned}
            disabled={care.busy}
            onCheckedChange={(pinned) => care.change({ pinned })}
          >
            {t('bots.chat.file.skill.pin')}
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem
            disabled={care.busy || unsaved}
            onClick={() => care.change({ pinned: false, archived: true })}
          >
            {t(unsaved ? 'bots.chat.file.skill.archiveOnceSaved' : 'bots.chat.file.skill.archive')}
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem variant="destructive" disabled={care.busy} onClick={onDelete}>
        {t('bots.chat.file.skill.delete')}
      </DropdownMenuItem>
    </>
  );
}
