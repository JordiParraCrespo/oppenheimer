import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { AutomationsList } from '../sections/automations-list';

/**
 * Every automation of the workspace, each with the switch that pauses it.
 * Opened from the menu in Account (the tab bar holds Plan, Sessions and
 * Employees), so it is pushed with the system's bar and its large title.
 */
export function AutomationsScreen() {
  const { t } = useTranslation();

  return (
    <>
      <Stack.Screen options={{ title: t('nav.automations') }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="flex-grow"
      >
        <AutomationsList />
      </ScrollView>
    </>
  );
}
