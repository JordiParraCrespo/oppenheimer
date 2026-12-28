import { cn } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/** One section of the page: its anchor, its heading in two inks, and what it shows. */
export function LandingSection({
  id,
  title,
  titleRest,
  className,
  children,
}: {
  id: string;
  title: string;
  /** The heading's second sentence, on its own line in the muted ink. */
  titleRest?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-16 border-t border-border-subtle">
      <div className={cn('mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28', className)}>
        <h2 className="text-h1 font-medium text-balance">
          {title}
          {titleRest ? <span className="block text-fg-muted">{titleRest}</span> : null}
        </h2>
        {children}
      </div>
    </section>
  );
}
