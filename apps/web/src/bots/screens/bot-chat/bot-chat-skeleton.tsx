import {
  ActivityPanel,
  ActivityPanelHead,
  ChatComposer,
  ChatFaceSkeleton,
  ChatFloatingHead,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { LoadingStatus, PageBar, SidebarToggle } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BotTranscriptSkeleton } from '../../bot-transcript/bot-transcript-skeleton';
import { ToolCallsToggle } from '../../components/tool-calls-toggle';
import { useToolCallsShown } from '../../hooks/use-tool-calls-shown';
import { useActivityPanelShown } from './hooks/use-activity-panel';

function noop() {}

/** A composer chip's place: the 30px tool button, its label a bar. */
const chip = (width: string) => (
  <span aria-hidden className="flex h-[30px] items-center px-2.5">
    <Skeleton shape="sm" className={`h-3 ${width}`} />
  </span>
);

/**
 * A bot's chat before the bot answers, laid out as `BotChat` draws it: the
 * bot's face and name as bars over the transcript's ghost, at the scrolling
 * pane's padding, the sidebar toggle in its corner, and the
 * composer's own frame in its one-row layout, the box off and its chips as bars,
 * beside the panel's column where it will show, so
 * nothing moves when the bot lands but the bars turning into words. With
 * `tabs` (the bot opened inside Sessions) a bar of the tabs stands over it, as it will.
 */
export function BotChatSkeleton({ tabs }: { tabs?: ReactNode }) {
  const { t } = useTranslation();
  const toolCalls = useToolCallsShown();
  const panel = useActivityPanelShown();
  const wrench = (
    <ToolCallsToggle
      variant={tabs ? 'quiet' : 'floating'}
      size={tabs ? 'sm' : 'md'}
      shown={toolCalls.shown}
      onShownChange={toolCalls.setShown}
    />
  );
  return (
    <div aria-busy className="flex min-h-0 flex-1 flex-col">
      <LoadingStatus />
      {tabs ? <PageBar title={tabs} tone="chrome" actions={wrench} /> : null}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 overflow-hidden px-4 pt-31 md:pt-34 pb-4 sm:px-8">
            <ChatFloatingHead
              leading={tabs ? null : <SidebarToggle variant="floating" size="md" />}
              actions={tabs ? null : wrench}
            >
              <ChatFaceSkeleton />
            </ChatFloatingHead>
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
                  onAttach={noop}
                  tools={chip('w-24')}
                  engine={
                    <>
                      {chip('w-20')}
                      {chip('w-14')}
                    </>
                  }
                  labels={{
                    send: t('bots.chat.send'),
                    stop: t('bots.chat.stop'),
                    attach: t('bots.chat.images.attach'),
                  }}
                />
              </div>
            </div>
          </div>
        </div>
        {panel.shown ? (
          <ActivityPanel aria-hidden>
            {/* A block stands in here: the face is one square picture. */}
            <ActivityPanelHead
              avatar={<Skeleton shape="face" className="size-26" />}
              name={<Skeleton shape="sm" className="h-5 w-24" />}
            />
          </ActivityPanel>
        ) : null}
      </div>
    </div>
  );
}
