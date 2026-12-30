import { DiffStat, ToolCallRow } from '@oppenheimer/design-system-web';
import {
  type ChatToolCall,
  commandPurposeOf,
  firstLine,
  onlyNamesImages,
  shownImages,
} from '@oppenheimer/frontend-consumer';
import { ChatToolOutput } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { groupKindOf } from '../../../lib/chat-view';
import { ChatImages } from '../chat-images';
import { ChatToolTarget } from './chat-tool-target';
import { chatToolIcon } from './lib/chat-icons';

/**
 * One call the agent made: its glyph and verb (for a command, what the agent
 * said it was for, as its terminal shows it), what it acted on, and how it
 * ended — the lines an edit changed, or a failure in red with its first line
 * under the row, readable without opening it. A call that returned something
 * folds over its output on the terminal ground, a JSON answer as a tree, and
 * over the images it read, which are asked of the host once it is open.
 */
export function ChatToolRow({ call }: { call: ChatToolCall }) {
  const { t } = useTranslation();
  const kind = groupKindOf(call.kind);
  const Icon = chatToolIcon(call.kind);
  // A command that said what it was for leads with those words; the
  // command after them is there to check, not to read, so it goes quiet.
  const purpose = commandPurposeOf(call);
  const verb =
    purpose ?? (kind === 'mcp' || kind === 'other' ? call.label : t(`sessions.chat.verb.${kind}`));
  const failed = call.status === 'failed';
  const excerpt = failed ? firstLine(call.output) : null;
  const changed = call.diff ? (
    <DiffStat additions={call.diff.additions} deletions={call.diff.deletions} />
  ) : undefined;
  const images = shownImages(call.images);
  // `[image]` alone stands for the images drawn under it.
  const said = images.length > 0 && onlyNamesImages(call.output) ? null : call.output;
  const output = !said ? undefined : (
    <ChatToolOutput text={call.truncated ? `${said}\n… ${t('sessions.chat.truncated')}` : said} />
  );
  return (
    <ToolCallRow
      icon={<Icon />}
      verb={verb}
      target={
        purpose && call.target ? (
          <span title={call.target} className="text-fg-subtle">
            {call.target}
          </span>
        ) : (
          <ChatToolTarget call={call} />
        )
      }
      meta={failed ? t('sessions.chat.failedCall') : changed}
      tone={failed ? 'danger' : 'default'}
      error={excerpt}
      output={output}
    >
      {images.length > 0 ? <ChatImages images={images} source={call.target} /> : null}
    </ToolCallRow>
  );
}
