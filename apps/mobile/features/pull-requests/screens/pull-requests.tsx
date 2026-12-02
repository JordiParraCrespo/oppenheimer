import { GitPullRequest } from '@oppenheimer/design-system-mobile/icons';
import { TabPlaceholder } from '@oppenheimer/frontend-mobile';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';

/**
 * Pull requests, opened from the menu in Account. The list comes in a later
 * slice; for now it says so.
 */
export function PullRequestsScreen() {
  const { t } = useTranslation();

  return (
    <>
      <Stack.Screen options={{ title: t('nav.pullRequests') }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="flex-grow"
      >
        <TabPlaceholder
          icon={GitPullRequest}
          description={t('common.comingToMobile.pullRequests')}
        />
      </ScrollView>
    </>
  );
}
