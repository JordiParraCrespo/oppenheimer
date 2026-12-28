import { useTranslation } from 'react-i18next';
import { LandingBoard } from './landing-board';
import { LandingBrowser } from './landing-browser';
import { LandingFeature } from './landing-feature';
import { LandingPhoto } from './landing-photo';
import { LandingSection } from './landing-section';

export function LandingWorkflow() {
  const { t } = useTranslation();

  return (
    <LandingSection
      id="workflow"
      title={t('public.landing.workflow.title')}
      titleRest={t('public.landing.workflow.titleRest')}
    >
      <div className="mt-14 grid gap-12 md:grid-cols-2 md:gap-6">
        <LandingFeature
          title={t('public.landing.workflow.plan.title')}
          body={t('public.landing.workflow.plan.body')}
        >
          <LandingPhoto
            file="oppenheimer-portrait"
            imageClassName="object-top"
            className="h-115 items-end lg:h-130 p-5"
          >
            <LandingBoard />
          </LandingPhoto>
        </LandingFeature>
        <LandingFeature
          title={t('public.landing.workflow.preview.title')}
          body={t('public.landing.workflow.preview.body')}
        >
          <LandingPhoto file="los-alamos-gate" className="h-115 items-center p-5 lg:h-130">
            <LandingBrowser className="w-full max-w-sm overflow-hidden rounded-lg shadow-modal" />
          </LandingPhoto>
        </LandingFeature>
      </div>
    </LandingSection>
  );
}
