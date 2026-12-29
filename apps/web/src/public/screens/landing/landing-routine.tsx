import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingSection } from './landing-section';
import { LandingShot } from './landing-shot';

const PARTS = ['automations', 'analytics'] as const;

/** The two screens about work nobody is watching: what starts it, and what it costs. */
export function LandingRoutine() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="automations" className="grid gap-14 lg:grid-cols-2 lg:gap-8">
      {PARTS.map((part) => (
        <article key={part}>
          <LandingShot shot={part} />
          <h2 className="mt-7 font-display text-h2 font-semibold text-pretty">
            {t(`${part}.title`)}
          </h2>
          <p className="mt-3 max-w-md text-body text-pretty text-fg-muted">{t(`${part}.body`)}</p>
        </article>
      ))}
    </LandingSection>
  );
}
