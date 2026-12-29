import { Button } from '@oppenheimer/design-system-web';
import { Link, useMatchRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * The sidebar's New session button, blue wherever the sidebar shows. On New
 * session itself the composer's send is the view's primary action, so the
 * button steps back to secondary there. A component of its own, so a
 * navigation redraws this button and not the list. It draws no focus ring: the
 * user asked for none on this button.
 */
export function NewSessionButton() {
  const { t } = useTranslation();
  const matchRoute = useMatchRoute();
  const here = Boolean(matchRoute({ to: '/sessions/new' }));
  return (
    <Button
      size="sm"
      block
      className="focus-visible:outline-none"
      variant={here ? 'secondary' : 'primary'}
      aria-current={here ? 'page' : undefined}
      render={<Link to="/sessions/new" />}
    >
      {t('nav.newSession')}
    </Button>
  );
}
