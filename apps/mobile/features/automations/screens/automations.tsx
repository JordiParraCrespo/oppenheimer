import { PushedScreen } from '@oppenheimer/frontend-mobile';
import { useTranslation } from 'react-i18next';
import { AutomationsList } from '../sections/automations-list';

/**
 * Every automation of the workspace, each with the switch that pauses it,
 * pushed over the tabs from the menu drawer.
 */
export function AutomationsScreen() {
  const { t } = useTranslation();

  return (
    <PushedScreen title={t('nav.automations')}>
      <AutomationsList />
    </PushedScreen>
  );
}
