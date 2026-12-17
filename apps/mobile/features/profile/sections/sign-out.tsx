import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { LogOut } from '@oppenheimer/design-system-mobile/icons';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { useAccountChange, useErrorMessage, useLogout } from '@oppenheimer/frontend-core/react';
import { deviceAccounts } from '@oppenheimer/frontend-mobile';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

/**
 * Signs the active account out of the phone, and only it. When another
 * account is still signed in, the app moves to it; with none, it is back at
 * the welcome screen.
 */
export function SignOut() {
  const { t } = useTranslation();
  const router = useRouter();
  const resolveError = useErrorMessage();
  const change = useAccountChange();
  const logout = useLogout({
    onSuccess: async () => {
      if (!deviceAccounts.snapshot().current) {
        router.replace('/(auth)/welcome');
        return;
      }
      await change(() => {});
      router.replace('/');
    },
  });

  return (
    <View className="gap-2">
      <View className="overflow-hidden rounded-2xl border border-border-subtle bg-card">
        <Pressable
          accessibilityRole="button"
          disabled={logout.isPending}
          onPress={() => logout.mutate()}
          className="h-12 flex-row items-center gap-3 px-4 active:bg-accent"
        >
          <Icon as={LogOut} size={17} className="text-destructive" />
          <Text variant="body" tone="destructive">
            {t('nav.logOut')}
          </Text>
        </Pressable>
      </View>
      {logout.error ? (
        <View className="px-1">
          <Text role="alert" variant="caption" tone="destructive">
            {resolveError(logout.error, t('nav.logOutFailed')).message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
