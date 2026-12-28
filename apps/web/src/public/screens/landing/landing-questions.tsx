import { Disclosure, DisclosurePanel, DisclosureTrigger } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();

  return (
    <LandingSection
      id="questions"
      title={t('public.landing.questions.title')}
      className="grid gap-10 md:grid-cols-2 md:gap-6"
    >
      <div className="divide-y divide-border-subtle border-y border-border-subtle">
        {QUESTIONS.map((key) => (
          <div key={key} className="py-4">
            <Disclosure>
              <DisclosureTrigger>
                <span className="text-body">
                  {t(`public.landing.questions.items.${key}.question`)}
                </span>
              </DisclosureTrigger>
              <DisclosurePanel>
                <p className="text-body text-fg-muted">
                  {t(`public.landing.questions.items.${key}.answer`)}
                </p>
              </DisclosurePanel>
            </Disclosure>
          </div>
        ))}
      </div>
    </LandingSection>
  );
}
