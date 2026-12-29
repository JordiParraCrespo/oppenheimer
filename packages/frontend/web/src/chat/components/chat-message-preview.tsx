import { ChatNavigatorPreview } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { MarkdownLine, markdownText } from '../../markdown';
import { firstLine, hasLaidOutBlock, previewStart } from '../lib/message-preview';

/** One message in the navigator's card: its first line, then the start of its answer, or that the agent is on it. */
export function ChatMessagePreview({
  text,
  reply,
  working,
}: {
  text: string;
  /** What the agent answered, as markdown; empty while it has said nothing. */
  reply: string;
  working: boolean;
}) {
  const { t } = useTranslation();
  const start = previewStart(reply);
  const said = hasLaidOutBlock(start) ? markdownText(start) : <MarkdownLine source={start} />;
  const waiting = working ? t('common.chat.navigator.working') : null;
  return (
    <ChatNavigatorPreview title={firstLine(text)}>{start ? said : waiting}</ChatNavigatorPreview>
  );
}
