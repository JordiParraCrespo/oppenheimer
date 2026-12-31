import type { ComponentProps } from 'react';
import { isSkillFile, type OpenFile } from '../../../../lib/document-files';
import { BotDocumentEditor } from './bot-document-editor';
import { BotMemoryEditor } from './bot-memory-editor/bot-memory-editor';
import { BotSkillEditor } from './bot-skill-editor';

/** One of the bot's files, open beside its chat. Each file is an editor of its own. */
export function BotFileEditor({
  file,
  onSkillAdded,
  ...props
}: ComponentProps<typeof BotMemoryEditor> & {
  file: OpenFile;
  /** A new skill was saved, and is one of the bot's files now. */
  onSkillAdded: (skillId: string) => void;
}) {
  if (isSkillFile(file)) {
    return <BotSkillEditor file={file} onSkillAdded={onSkillAdded} {...props} />;
  }
  if (file === 'memory') return <BotMemoryEditor {...props} />;
  return <BotDocumentEditor file={file} {...props} />;
}
