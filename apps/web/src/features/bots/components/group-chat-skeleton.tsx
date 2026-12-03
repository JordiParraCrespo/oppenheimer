import { ChatComposer, IconButton, Skeleton } from '@oppenheimer/design-system-web';
import { Ellipsis } from '@oppenheimer/design-system-web/icons';
import { LoadingStatus, PageBar } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotTranscriptSkeleton } from './bot-transcript-skeleton';

function noop() {}

/**
 * A group chat before the room answers, laid out as the room draws it: the
 * page bar with the members' faces and the name as bars and the menu in its
 * slot, the transcript's ghost, and the composer's own frame, off.
 */
export function GroupChatSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy className="flex min-h-0 flex-1 flex-col">
      <LoadingStatus />
      <PageBar
        tone="ground"
        leading={<Skeleton shape="sm" className="h-5.5 w-12" />}
        title={
          <span className="flex h-5 items-center">
            <Skeleton shape="sm" className="h-3.5 w-32" />
          </span>
        }
        actions={
          <IconButton
            aria-label={t('bots.groupChat.room.actions')}
            size="sm"
            variant="quiet"
            disabled
          >
            <Ellipsis />
          </IconButton>
        }
      />
      <div className="min-h-0 flex-1 overflow-hidden px-4 pt-6 pb-10 sm:px-8">
        <BotTranscriptSkeleton />
      </div>
      <div className="@container">
        <div className="px-3 pb-3 @2xl:px-8 @2xl:pb-4">
          <div className="mx-auto flex w-full max-w-190 flex-col gap-2">
            <ChatComposer
              inert
              disabled
              value=""
              onValueChange={noop}
              onSubmit={noop}
              placeholder={t('bots.groupChat.room.placeholder')}
              labels={{ send: t('bots.groupChat.room.send') }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
