import { ChatMarker } from '@oppenheimer/design-system-web';
import { LoaderCircle } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { answeringLine } from '@/features/bots/lib/group-chat';

/**
 * Who is answering in the room now, or waiting their turn to, under its last
 * line: "Ada is answering…", "Ada and Curie are answering…". Nothing when
 * nobody is.
 */
export function GroupChatAnswering({ names }: { names: readonly string[] }) {
  const { t } = useTranslation();
  const line = answeringLine(names);
  if (!line) return null;
  return (
    <div role="status">
      <ChatMarker icon={<LoaderCircle aria-hidden className="motion-safe:animate-spin" />}>
        <span className="motion-safe:animate-shimmer">
          {line.key === 'one'
            ? t('bots.groupChat.room.answering.one', line.values)
            : line.key === 'two'
              ? t('bots.groupChat.room.answering.two', line.values)
              : t('bots.groupChat.room.answering.many', line.values)}
        </span>
      </ChatMarker>
    </div>
  );
}
