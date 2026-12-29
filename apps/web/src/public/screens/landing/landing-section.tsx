import { cn } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/** One section of the page: the anchor the header links to, the column and the space around it. */
export function LandingSection({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn('mx-auto max-w-6xl scroll-mt-16 px-5 py-14 sm:px-8 lg:py-20', className)}
    >
      {children}
    </section>
  );
}
