import { Disclosure, DisclosurePanel, DisclosureTrigger } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';

const QUESTIONS = [
  'machines',
  'subscription',
  'offline',
  'team',
  'selfHost',
  'google',
  'ready',
] as const;

export function LandingQuestions() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="questions" className="grid gap-10 lg:grid-cols-2 lg:gap-12">
      <LandingHeading title={t('questions.title')} />
      <div className="divide-y divide-border-subtle border-y border-border-subtle">
        {QUESTIONS.map((key) => (
          <div key={key} className="py-4">
            <Disclosure>
              <DisclosureTrigger>
                <span className="text-body">{t(`questions.items.${key}.question`)}</span>
              </DisclosureTrigger>
              <DisclosurePanel>
                <p className="text-body text-fg-muted">{t(`questions.items.${key}.answer`)}</p>
              </DisclosurePanel>
            </Disclosure>
          </div>
        ))}
      </div>
    </LandingSection>
  );
}
