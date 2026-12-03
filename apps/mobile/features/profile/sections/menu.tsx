import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { AlarmClock, GitPullRequest } from '@oppenheimer/design-system-mobile/icons';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { AccountButton, useMenuDrawer } from '@oppenheimer/frontend-mobile';
import { type Href, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * The places the tab bar has no room for, as the console's phone menu holds
 * them: Automations and Pull requests.
 */
const PLACES = [
  { href: '/automations', label: 'nav.automations', icon: AlarmClock },
  { href: '/pull-requests', label: 'nav.pullRequests', icon: GitPullRequest },
] as const satisfies readonly { href: Href; label: string; icon: unknown }[];

/**
 * The menu drawer's body: the product's name, the places the tab bar has no
 * room for, and the account's avatar at the foot, which opens Account. A
 * press closes the drawer and pushes the place over the tabs.
 */
export function Menu() {
  const { t } = useTranslation();
  const router = useRouter();
  const drawer = useMenuDrawer();

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      <View className="px-5 pt-3 pb-4">
        <Text variant="h3">{t('common.appName')}</Text>
      </View>
      <View role="navigation" aria-label={t('nav.menu')} className="flex-1 px-2">
        {PLACES.map((place) => (
          <Pressable
            key={place.href}
            accessibilityRole="link"
            onPress={() => {
              drawer.close();
              router.push(place.href);
            }}
            className="h-12 flex-row items-center gap-3 rounded-xl px-3 active:bg-accent"
          >
            <Icon as={place.icon} size={20} />
            <Text variant="body">{t(place.label)}</Text>
          </Pressable>
        ))}
      </View>
      <View className="flex-row px-5 pb-2">
        <AccountButton href="/account" onPress={drawer.close} />
      </View>
    </SafeAreaView>
  );
}
