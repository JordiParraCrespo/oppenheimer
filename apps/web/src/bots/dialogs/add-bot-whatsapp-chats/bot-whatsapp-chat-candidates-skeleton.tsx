import { Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';

/** Add chats' list before it answers: a few rows, each a tick, a name and who answers it now. */
export function BotWhatsappChatCandidatesSkeleton() {
  return (
    <ul aria-busy className="m-0 flex list-none flex-col p-0">
      <LoadingStatus />
      {['w-40', 'w-56', 'w-32', 'w-48'].map((width) => (
        <li key={width} className="flex items-center gap-3 py-2">
          <Skeleton className="size-4 shrink-0" />
          <span className="flex flex-col gap-1">
            <span className="flex h-5 items-center">
              <Skeleton className={`h-3.5 ${width}`} />
            </span>
            <span className="flex h-4 items-center">
              <Skeleton className="h-3 w-24" />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
