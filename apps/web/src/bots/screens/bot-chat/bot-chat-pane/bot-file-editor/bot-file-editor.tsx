import type { ComponentProps } from 'react';
import type { BotFile } from '../../../../lib/document-files';
import { BotDocumentEditor } from './bot-document-editor';
import { BotMemoryEditor } from './bot-memory-editor/bot-memory-editor';

/** One of the bot's files, open beside its chat. Each file is an editor of its own. */
export function BotFileEditor({
  file,
  ...props
}: ComponentProps<typeof BotMemoryEditor> & { file: BotFile }) {
  if (file === 'memory') return <BotMemoryEditor {...props} />;
  return <BotDocumentEditor file={file} {...props} />;
}
