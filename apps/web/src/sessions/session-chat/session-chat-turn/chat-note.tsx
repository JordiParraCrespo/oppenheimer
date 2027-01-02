import { ChatReply } from '@oppenheimer/design-system-web';
import { MarkdownLine } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * What the agent told the person between two calls. Its words are its API's
 * summary of the note, not the note, so the line says so, as the terminal's does.
 */
export function ChatNote({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <ChatReply>
      <p>
        <MarkdownLine source={text} />
        <span data-slot="chat-note-label" className="text-fg-subtle">
          {` · ${t('sessions.chat.note')}`}
        </span>
      </p>
    </ChatReply>
  );
}
