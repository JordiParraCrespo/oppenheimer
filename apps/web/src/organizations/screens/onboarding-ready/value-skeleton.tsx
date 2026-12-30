import { Skeleton } from '@oppenheimer/design-system-web';

/** A row's value while its read is on its way: a bar at the line's height. */
export function ValueSkeleton({ className }: { className: string }) {
  return (
    <span className="inline-flex h-5 items-center align-bottom">
      <Skeleton shape="sm" className={className} />
    </span>
  );
}
