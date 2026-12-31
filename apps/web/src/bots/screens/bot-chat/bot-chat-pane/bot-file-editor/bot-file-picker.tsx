import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@oppenheimer/design-system-web';
import { ChevronDown } from '@oppenheimer/design-system-web/icons';
import { BOT_DOCUMENT_NAMES, type BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { DOCUMENT_FILE } from '../../../../lib/document-files';

/** The open file's name, which opens the others. */
export function BotFilePicker({
  file,
  onFileChange,
}: {
  file: BotDocumentName;
  onFileChange: (file: BotDocumentName) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="shrink-0 px-2.5 text-body" />}
      >
        {DOCUMENT_FILE[file]}
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={file}
          onValueChange={(next) => onFileChange(next as BotDocumentName)}
        >
          {BOT_DOCUMENT_NAMES.map((name) => (
            <DropdownMenuRadioItem key={name} value={name}>
              {DOCUMENT_FILE[name]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
