import { TraceOutput } from '@oppenheimer/design-system-web';
import {
  type ChatToolCall,
  onlyNamesImages,
  type SearchResult,
  shownImages,
} from '@oppenheimer/frontend-consumer';
import { ChatSearchOutput, ChatToolOutput } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ChatImages } from '../chat-images';

/**
 * What a call returned, under its line once it is open: the pages a search
 * found, or its text, a JSON answer as a tree; then the images it read, which
 * are asked of the host only now.
 */
export function ChatToolReturned({
  call,
  pages,
}: {
  call: ChatToolCall;
  /** The pages its output lists, when it is a web search. */
  pages: readonly SearchResult[];
}) {
  const { t } = useTranslation();
  const images = shownImages(call.images);
  // `[image]` alone stands for the images drawn under it.
  const said = images.length > 0 && onlyNamesImages(call.output) ? null : call.output;
  const text = said && call.truncated ? `${said}\n… ${t('sessions.chat.truncated')}` : said;
  return (
    <>
      {text ? (
        <TraceOutput>
          {pages.length > 0 ? (
            <ChatSearchOutput pages={pages} output={text} />
          ) : (
            <ChatToolOutput text={text} />
          )}
        </TraceOutput>
      ) : null}
      {images.length > 0 ? (
        <div className="mt-1 mb-2 flex flex-wrap gap-1.5">
          <ChatImages images={images} source={call.target} />
        </div>
      ) : null}
    </>
  );
}
