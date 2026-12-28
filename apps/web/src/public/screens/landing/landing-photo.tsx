import { cn } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/**
 * An archive photograph with a piece of the console in front of it. The
 * picture is decoration and what is in front is an example, so neither is
 * read out nor reachable: the words beside them say what they show.
 */
export function LandingPhoto({
  file,
  imageClassName,
  className,
  children,
}: {
  /** A file of `public/imagery/`, without its extension. */
  file: string;
  /** Where the photograph is anchored in the frame. */
  imageClassName?: string;
  /** The frame's height, and where the example sits in it. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      inert
      className={cn(
        'relative isolate flex justify-center overflow-hidden rounded-xl bg-canvas-recessed',
        className,
      )}
    >
      <img
        src={`/imagery/${file}.webp`}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn('absolute inset-0 -z-10 size-full object-cover', imageClassName)}
      />
      {children}
    </div>
  );
}
