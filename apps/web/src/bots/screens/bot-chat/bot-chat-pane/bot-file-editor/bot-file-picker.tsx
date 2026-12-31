import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@oppenheimer/design-system-web';
import { ChevronDown } from '@oppenheimer/design-system-web/icons';
import { useBotSkills } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BOT_FILE_NAME, BOT_FILES, type OpenFile, skillFile } from '../../../../lib/document-files';
import { useFileName } from '../hooks/use-file-name';

/** The open file's name, which opens the others: the bot's files, then its skills in use. */
export function BotFilePicker({
  botId,
  file,
  onFileChange,
}: {
  botId: string;
  file: OpenFile;
  onFileChange: (file: OpenFile) => void;
}) {
  const { t } = useTranslation();
  const name = useFileName(botId, file);
  const { data, error } = useBotSkills(botId);
  const skills = data?.filter((skill) => !skill.archived) ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="min-w-0 px-2.5 text-body" />}>
        <span className="truncate">{name}</span>
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={file}
          onValueChange={(next) => onFileChange(next as OpenFile)}
        >
          {BOT_FILES.map((each) => (
            <DropdownMenuRadioItem key={each} value={each}>
              {BOT_FILE_NAME[each]}
            </DropdownMenuRadioItem>
          ))}
          {skills.length > 0 ? (
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('bots.settings.skills.title')}</DropdownMenuLabel>
              {skills.map((skill) => (
                <DropdownMenuRadioItem key={skill.id} value={skillFile(skill.id)}>
                  {skill.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuGroup>
          ) : null}
        </DropdownMenuRadioGroup>
        {data ? null : <ErrorAlert error={error} fallback={t('bots.settings.skills.loadFailed')} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
