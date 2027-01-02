import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@oppenheimer/design-system-web';
import { ChevronDown } from '@oppenheimer/design-system-web/icons';
import { BOT_FILE_NAME, BOT_FILES, type BotFile } from '../../../../lib/document-files';

/** The open file's name, which opens the others. */
export function BotFilePicker({
  file,
  onFileChange,
}: {
  file: BotFile;
  onFileChange: (file: BotFile) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="shrink-0 px-2.5 text-body" />}
      >
        {BOT_FILE_NAME[file]}
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={file}
          onValueChange={(next) => onFileChange(next as BotFile)}
        >
          {BOT_FILES.map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {BOT_FILE_NAME[name]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
