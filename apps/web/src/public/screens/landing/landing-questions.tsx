import { Disclosure, DisclosurePanel, DisclosureTrigger } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';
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
    <LandingSection
      id="questions"
      title={t('questions.title')}
      className="grid gap-10 md:grid-cols-2 md:gap-6"
    >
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
