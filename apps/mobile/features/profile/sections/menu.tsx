import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { AlarmClock, ChevronRight, GitPullRequest } from '@oppenheimer/design-system-mobile/icons';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { type Href, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

/**
 * The places the tab bar has no room for, as the console's phone menu holds
 * them: Automations and Pull requests. A press closes the sheet and pushes
 * the place over the tabs.
 */
const PLACES = [
  { href: '/automations', label: 'nav.automations', icon: AlarmClock },
  { href: '/pull-requests', label: 'nav.pullRequests', icon: GitPullRequest },
] as const satisfies readonly { href: Href; label: string; icon: unknown }[];

export function Menu() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <View>
      <View className="px-1 pb-2">
        <Text variant="overline">{t('nav.menu')}</Text>
      </View>
      <View className="overflow-hidden rounded-2xl border border-border-subtle bg-card">
        {PLACES.map((place, index) => (
          <Pressable
            key={place.href}
            accessibilityRole="link"
            onPress={() => {
              router.dismiss();
              router.push(place.href);
            }}
            className={`h-12 flex-row items-center gap-3 px-4 active:bg-accent ${index ? 'border-t border-border-subtle' : ''}`}
          >
            <Icon as={place.icon} size={17} />
            <Text variant="body" className="flex-1">
              {t(place.label)}
            </Text>
            <Icon as={ChevronRight} size={17} className="text-muted-foreground" />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
