import { Button, useSidebar } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * New session at the foot of the phone's drawer, the console's one primary
 * action from anywhere: a floating pill beside the account's avatar. A press
 * opens New session and closes the drawer.
 */
export function NewSessionPill() {
  const { t } = useTranslation();
  const { setOpenMobile } = useSidebar();
  return (
    <Button
      size="lg"
      variant="primary"
      className="shadow-popover"
      render={<Link to="/sessions/new" onClick={() => setOpenMobile(false)} />}
    >
      <Plus />
      {t('nav.newSession')}
    </Button>
  );
}
