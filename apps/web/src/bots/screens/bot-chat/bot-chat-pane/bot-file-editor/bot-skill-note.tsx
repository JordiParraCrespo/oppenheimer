import { Button, FileEditorNote } from '@oppenheimer/design-system-web';
import { Archive, Info } from '@oppenheimer/design-system-web/icons';
import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/** What a skill's file is, over its text and no part of it; of an archived one, that the bot does not use it. */
export function BotSkillNote({
  skill,
  botName,
  restoring,
  onRestore,
}: {
  skill: BotSkillEntity | null;
  botName: string;
  restoring: boolean;
  onRestore: () => void;
}) {
  const { t } = useTranslation();
  if (skill?.archived) {
    return (
      <FileEditorNote
        icon={<Archive aria-hidden />}
        title={t('bots.chat.file.skill.archived.title')}
        action={
          <Button
            size="sm"
            variant="secondary"
            pending={restoring}
            pendingLabel={t('bots.settings.skills.archived.restoring')}
            onClick={onRestore}
          >
            {t('bots.settings.skills.archived.restore')}
          </Button>
        }
      >
        {t('bots.chat.file.skill.archived.body', { name: botName })}
      </FileEditorNote>
    );
  }
  const isOnlyYours = skill?.modelInvocable === false;
  return (
    <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
      {isOnlyYours
        ? t('bots.chat.file.about.yourSkill', { name: botName, command: skill.command })
        : t('bots.chat.file.about.skill', { name: botName })}
    </FileEditorNote>
  );
}
