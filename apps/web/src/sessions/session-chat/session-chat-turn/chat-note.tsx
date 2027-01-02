import { ChatReply } from '@oppenheimer/design-system-web';
import { ChatCode, Markdown } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * What the agent told the person between two calls. Its words are its API's
 * summary of the note, not the note, so they end by saying so, as the terminal's do.
 */
export function ChatNote({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <ChatReply>
      <Markdown
        source={text}
        code={(block) => <ChatCode code={block.code} language={block.language} />}
        caret={
          <span data-slot="chat-note-label" className="text-fg-subtle">
            {` · ${t('sessions.chat.note')}`}
          </span>
        }
      />
    </ChatReply>
  );
}
