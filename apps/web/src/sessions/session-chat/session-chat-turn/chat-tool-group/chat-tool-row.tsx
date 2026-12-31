import { DiffStat, TraceStep } from '@oppenheimer/design-system-web';
import {
  type ChatToolCall,
  firstLine,
  isWebSearch,
  searchResults,
  shownImages,
} from '@oppenheimer/frontend-consumer';
import { searchCountKey } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { doneWords } from '../../../lib/chat-call-words';
import { ChatToolReturned } from './chat-tool-returned';
import { ChatToolTarget } from './chat-tool-target';
import { ChatToolTitle } from './chat-tool-title';
import { chatToolIcon } from './lib/chat-icons';

/**
 * One call the agent made: its glyph and words (for a command, what the agent
 * said it was for, as its terminal shows it), what it acted on, and how it
 * ended: the lines an edit changed, the pages a search found, or "failed" in
 * red with why under it, readable without opening it. A call that returned
 * something opens to it (`ChatToolReturned`).
 */
export function ChatToolRow({ call }: { call: ChatToolCall }) {
  const { t } = useTranslation();
  const Icon = chatToolIcon(call.kind);
  const failed = call.status === 'failed';
  const pages = isWebSearch(call) ? searchResults(call.output ?? '') : [];
  const returned = Boolean(call.output) || shownImages(call.images).length > 0;

  function metaOf() {
    if (failed) return undefined;
    if (call.diff) {
      return <DiffStat additions={call.diff.additions} deletions={call.diff.deletions} />;
    }
    return pages.length > 0
      ? t(searchCountKey(call.truncated), { count: pages.length })
      : undefined;
  }

  return (
    <TraceStep
      icon={<Icon />}
      title={<ChatToolTitle call={call} words={doneWords(call, t)} />}
      target={<ChatToolTarget call={call} />}
      failed={failed ? t('common.chat.tools.failed') : undefined}
      error={failed ? firstLine(call.output) : undefined}
      meta={metaOf()}
    >
      {returned ? <ChatToolReturned call={call} pages={pages} /> : null}
    </TraceStep>
  );
}
