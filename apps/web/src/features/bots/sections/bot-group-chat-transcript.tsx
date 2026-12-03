import { ChatMarker, ChatTranscript, TranscriptDivider } from '@oppenheimer/design-system-web';
import { LoaderCircle } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import {
  useLoadOlderBotGroupChatLines,
  useSuspenseBotGroupChatLines,
} from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupChatAnswering } from '@/features/bots/components/group-chat-answering';
import { GroupChatHello } from '@/features/bots/components/group-chat-hello';
import { GroupChatLine } from '@/features/bots/components/group-chat-line';
import { useOlderOnScrollUp } from '@/features/bots/hooks/use-older-on-scroll-up';
import { groupChatMembers } from '@/features/bots/lib/group-chat';

/**
 * A group chat's lines, oldest first: the person's on the right, each bot's
 * under its face and name, a divider where the day changes; then who is
 * answering now. Before the first line, how the room works. Scrolled to the
 * top, the lines older than the newest page are read a page at a time and
 * laid above, the reader's place kept (`useOlderOnScrollUp`). A line by a bot
 * that has left the room but still exists keeps its name; one by a bot
 * deleted since is a removed bot. A refetch that fails keeps the lines and
 * says so above them.
 */
export function BotGroupChatTranscript({
  groupChatId,
  bots,
}: {
  groupChatId: string;
  /** Every bot of the reader's, whose names and faces the lines are drawn with. */
  bots: readonly BotEntity[];
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { data: transcript, error } = useSuspenseBotGroupChatLines(groupChatId);
  const {
    top,
    loading,
    error: olderError,
  } = useOlderOnScrollUp(
    useLoadOlderBotGroupChatLines(groupChatId),
    transcript.hasOlder,
    transcript.lines[0]?.id,
  );
  const time = dateFormatter(locale, { timeStyle: 'short' });
  const day = dateFormatter(locale, { dateStyle: 'medium' });
  const answering = groupChatMembers(transcript.workingBotIds, bots).map((bot) => bot.name);

  return (
    <>
      <ErrorAlert error={error} fallback={t('bots.groupChat.room.linesFailed')} className="mb-4" />
      {transcript.lines.length === 0 && !transcript.hasOlder ? (
        <GroupChatHello />
      ) : (
        <>
          {transcript.hasOlder ? <div ref={top} aria-hidden /> : null}
          <ChatTranscript>
            {loading ? (
              <ChatMarker icon={<LoaderCircle aria-hidden className="motion-safe:animate-spin" />}>
                {t('bots.groupChat.room.loadingOlder')}
              </ChatMarker>
            ) : null}
            <ErrorAlert error={olderError} fallback={t('bots.groupChat.room.olderFailed')} />
            {transcript.lines.map((line, index) => {
              const before = transcript.lines[index - 1];
              const newDay =
                index === 0 ||
                (before && day.format(before.createdAt) !== day.format(line.createdAt));
              const bot = line.botId ? bots.find((candidate) => candidate.id === line.botId) : null;
              return (
                <Fragment key={line.id}>
                  {newDay ? (
                    <TranscriptDivider>{day.format(line.createdAt)}</TranscriptDivider>
                  ) : null}
                  <GroupChatLine
                    line={line}
                    author={bot ? { name: bot.name, initials: bot.initials, face: bot.face } : null}
                    time={time.format(line.createdAt)}
                  />
                </Fragment>
              );
            })}
          </ChatTranscript>
        </>
      )}
      <div className="mx-auto mt-4 w-full max-w-190">
        <GroupChatAnswering names={answering} />
      </div>
    </>
  );
}
