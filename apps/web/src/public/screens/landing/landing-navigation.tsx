import { Link } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';

const SECTIONS = [
  { id: 'agents', key: 'agents' },
  { id: 'plan', key: 'plan' },
  { id: 'bots', key: 'bots' },
  { id: 'automations', key: 'automations' },
  { id: 'your-code', key: 'yourCode' },
  { id: 'questions', key: 'questions' },
] as const;

/** The page's sections, in the header where there is room for them. */
export function LandingNavigation() {
  const { t } = useLandingCopy();

  return (
    <nav
      aria-label={t('navigation.label')}
      className="hidden items-center gap-6 text-operate lg:flex"
    >
      {SECTIONS.map(({ id, key }) => (
        <Link key={id} muted href={`#${id}`}>
          {t(`navigation.${key}`)}
        </Link>
      ))}
    </nav>
  );
}
