import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { LogOut, UserPlus } from '@oppenheimer/design-system-mobile/icons';
import { Separator } from '@oppenheimer/design-system-mobile/separator';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { useErrorMessage, useLogoutAll, useSwitchAccount } from '@oppenheimer/frontend-core/react';
import {
  DeviceAccountRow,
  deviceAccounts,
  useDeviceAccountMove,
  useDeviceAccounts,
} from '@oppenheimer/frontend-mobile';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

/**
 * The switcher: every account signed in on this phone, the active one ticked.
 * Pressing another switches the whole app to it through the kernel's account
 * (which forgets everything the one before had loaded); pressing one whose
 * session ended moves the phone to it and opens the way to sign it in again.
 * Add another account opens the way in with an empty slot, the current
 * account kept to come back to. Sign out of all accounts ends every session
 * on the phone, each with its own cookie; when one refuses, it stops there
 * and says so, with the active account still signed in.
 */
export function DeviceAccounts() {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { accounts, active } = useDeviceAccounts();
  const switchAccount = useSwitchAccount();
  const move = useDeviceAccountMove();
  const logoutAll = useLogoutAll({ onSuccess: () => router.replace('/') });
  const full = !deviceAccounts.canAdd();
  const busy = logoutAll.isPending;

  return (
    <View className="gap-2">
      <View className="px-1">
        <Text variant="overline">{t('auth.deviceAccounts.title')}</Text>
      </View>
      <View className="overflow-hidden rounded-2xl border border-border-subtle bg-card">
        {accounts.map((account) => (
          <View key={account.slot}>
            <DeviceAccountRow
              account={account}
              current={account.slot === active}
              disabled={busy}
              onPress={async () => {
                if (!account.expired) {
                  switchAccount(account.userId);
                  return;
                }
                await move.to(account.slot);
                router.replace('/(auth)/welcome');
              }}
            />
            <Separator />
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: full || busy }}
          disabled={full || busy}
          onPress={async () => {
            if (await move.add()) router.replace('/(auth)/welcome');
          }}
          className="h-12 flex-row items-center gap-3 px-4 active:bg-accent"
        >
          <Icon as={UserPlus} size={17} className={full ? 'text-muted-foreground' : undefined} />
          <Text variant="body" tone={full ? 'muted' : undefined}>
            {t('auth.deviceAccounts.add')}
          </Text>
        </Pressable>
        {accounts.length > 1 ? (
          <>
            <Separator />
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => logoutAll.mutate()}
              className="h-12 flex-row items-center gap-3 px-4 active:bg-accent"
            >
              <Icon as={LogOut} size={17} className="text-destructive" />
              <Text variant="body" tone="destructive">
                {t('auth.deviceAccounts.signOutAll')}
              </Text>
            </Pressable>
          </>
        ) : null}
      </View>
      {full ? (
        <View className="px-1">
          <Text variant="caption">{t('auth.deviceAccounts.full')}</Text>
        </View>
      ) : null}
      {logoutAll.error ? (
        <View className="px-1">
          <Text role="alert" variant="caption" tone="destructive">
            {resolveError(logoutAll.error, t('auth.deviceAccounts.signOutAllFailed')).message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
