import { cn } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';
import { SHOTS, type Shot } from './lib/shots';

/** A screenshot of the console, in the theme the page is read in. */
export function LandingShot({ shot, className }: { shot: Shot; className?: string }) {
  const { t } = useLandingCopy();

  return (['light', 'dark'] as const).map((theme) => (
    <img
      key={theme}
      src={`/imagery/console/${shot}-${theme}.webp`}
      alt={t(`shots.${shot}`)}
      {...SHOTS[shot]}
      loading="lazy"
      decoding="async"
      className={cn(
        'h-auto w-full rounded-xl border border-border-subtle',
        className,
        theme === 'light' ? 'dark:hidden' : 'hidden dark:block',
      )}
    />
  ));
}
