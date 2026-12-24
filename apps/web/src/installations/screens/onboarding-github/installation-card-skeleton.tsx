import { Card, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';

/**
 * `InstallationCard`'s frame: the tick's pill, then the login and what it
 * covers, each a bar in a box of its line's height.
 */
export function InstallationCardSkeleton() {
  return (
    <Card aria-busy>
      <LoadingStatus />
      <div className="flex items-center gap-3 px-4.5 py-4">
        <Skeleton shape="pill" className="size-7 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex h-4.5 items-center">
            <Skeleton shape="sm" className="h-3 w-32" />
          </span>
          <span className="flex h-4 items-center">
            <Skeleton shape="sm" className="h-2.5 w-24" />
          </span>
        </span>
      </div>
    </Card>
  );
}
