import { Link } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

const SECTIONS = [
  { id: 'agents', key: 'agents' },
  { id: 'workflow', key: 'workflow' },
  { id: 'anywhere', key: 'anywhere' },
  { id: 'your-code', key: 'yourCode' },
  { id: 'questions', key: 'questions' },
] as const;

/** The page's sections, in the header where there is room for them. */
export function LandingNavigation() {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t('public.navigation.sections')}
      className="hidden items-center gap-6 text-operate lg:flex"
    >
      {SECTIONS.map(({ id, key }) => (
        <Link key={id} muted href={`#${id}`}>
          {t(`public.navigation.${key}`)}
        </Link>
      ))}
    </nav>
  );
}
