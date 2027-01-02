import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Skeleton,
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
  const { data, error, isPending, refetch } = useBotSkills(botId);
  // The open one is listed though it is archived, so the menu says which file this is.
  const skills = data?.filter((skill) => !skill.archived || skillFile(skill.id) === file) ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="min-w-0 shrink px-2.5 text-body" title={name} />}
      >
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
        {isPending ? <Skeleton shape="sm" className="m-2.5 h-3 w-32" /> : null}
        {error ? (
          <>
            <ErrorAlert error={error} fallback={t('bots.settings.skills.loadFailed')} />
            <DropdownMenuItem closeOnClick={false} onClick={() => void refetch()}>
              {t('common.retry')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
