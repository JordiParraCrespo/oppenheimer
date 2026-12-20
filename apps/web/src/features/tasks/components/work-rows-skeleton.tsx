import { Skeleton } from '@oppenheimer/design-system-web';

/**
 * A bar list before it answers: per row its label and figure, its bar and
 * the line under it, at the height a row lands at.
 */
export function WorkRowsSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      {['w-3/4', 'w-1/2', 'w-2/5'].map((width) => (
        <div key={width} className="flex h-13.5 flex-col justify-center gap-2">
          <div className="flex items-center justify-between">
            <Skeleton shape="sm" className="h-2.5 w-32" />
            <Skeleton shape="sm" className="h-2.5 w-10" />
          </div>
          <Skeleton shape="pill" className={`h-1.5 ${width}`} />
          <Skeleton shape="sm" className="h-2 w-48" />
        </div>
      ))}
    </div>
  );
}
