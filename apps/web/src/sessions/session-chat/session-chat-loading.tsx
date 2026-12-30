import { Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';

/**
 * The chat while its history arrives: a faint ghost of the turns to come, from
 * where the first of them will stand, fading as it goes down. Once the session
 * is read it is all that stands for a conversation not here yet, one opened or
 * one asked back, so it has no words of its own.
 */
export function SessionChatLoading() {
  return (
    <div aria-busy data-slot="chat-loading" className="flex flex-1 flex-col">
      <LoadingStatus />
      <div className="flex flex-col gap-6">
        <div className="flex justify-end opacity-80">
          <span className="flex h-11 w-60 items-center rounded-xl bg-chat-own px-4">
            <Skeleton shape="sm" className="h-3 w-full" />
          </span>
        </div>
        <div className="flex flex-col gap-2.5 opacity-60">
          <Skeleton shape="sm" className="h-3 w-11/12" />
          <Skeleton shape="sm" className="h-3 w-full" />
          <Skeleton shape="sm" className="h-3 w-3/5" />
        </div>
        <div className="flex justify-end opacity-40">
          <span className="flex h-11 w-44 items-center rounded-xl bg-chat-own px-4">
            <Skeleton shape="sm" className="h-3 w-full" />
          </span>
        </div>
        <div className="flex flex-col gap-2.5 opacity-20">
          <Skeleton shape="sm" className="h-3 w-4/5" />
          <Skeleton shape="sm" className="h-3 w-2/3" />
        </div>
      </div>
    </div>
  );
}
