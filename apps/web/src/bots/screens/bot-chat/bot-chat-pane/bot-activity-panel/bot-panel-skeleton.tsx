import { Skeleton } from '@oppenheimer/design-system-web';

const ROWS = ['a', 'b', 'c'];

/** A tab's heading and rows while it is read. */
export function BotPanelSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4 px-1 pt-2">
      <Skeleton className="h-4 w-32" />
      {ROWS.map((row) => (
        <div key={row} className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-sm" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
