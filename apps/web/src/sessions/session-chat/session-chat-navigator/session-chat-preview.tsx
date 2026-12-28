import { ChatNavigatorPreview } from '@oppenheimer/design-system-web';
import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { MarkdownLine, markdownText } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useChatTurn } from '../../hooks/use-session-chat';
import { firstLine, hasLaidOutBlock, replyStart } from './lib/chat-messages';

/** One message in the navigator's card: its first line, then the start of its answer, or that the agent is on it. */
export function SessionChatPreview({ chat, id }: { chat: Chat; id: string }) {
  const { t } = useTranslation();
  const turn = useChatTurn(chat, id);
  if (!turn?.prompt) return null;
  const reply = replyStart(turn);
  const start = hasLaidOutBlock(reply) ? markdownText(reply) : <MarkdownLine source={reply} />;
  const working = turn.working ? t('sessions.chat.navigator.working') : null;
  return (
    <ChatNavigatorPreview title={firstLine(turn.prompt.text)}>
      {reply ? start : working}
    </ChatNavigatorPreview>
  );
}
