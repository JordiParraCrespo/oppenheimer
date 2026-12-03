import { EmptyState } from '@oppenheimer/design-system-web';
import { MessagesSquare } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * A group chat before its first line: how the room works, quiet over the
 * box. Every bot reads the room and decides whether a line is theirs; `@`
 * makes one answer.
 */
export function GroupChatHello() {
  const { t } = useTranslation();
  return (
    <EmptyState>
      <EmptyState.Media variant="icon">
        <MessagesSquare />
      </EmptyState.Media>
      <EmptyState.Header>
        <EmptyState.Title>{t('bots.groupChat.room.helloTitle')}</EmptyState.Title>
        <EmptyState.Description>{t('bots.groupChat.room.hello')}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
