import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { LogOut, UserPlus } from '@oppenheimer/design-system-mobile/icons';
import { Separator } from '@oppenheimer/design-system-mobile/separator';
import { Text } from '@oppenheimer/design-system-mobile/text';
import {
  useAccountChange,
  useAccountSignOut,
  useErrorMessage,
} from '@oppenheimer/frontend-core/react';
import { DeviceAccountRow, deviceAccounts, useDeviceAccounts } from '@oppenheimer/frontend-mobile';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

/**
 * The switcher: every account signed in on this phone, the active one ticked.
 * Pressing another moves the whole app to it, with nothing of the one before
 * left on screen; Add another account opens the way in with an empty slot,
 * the current account kept to come back to; Sign out of all accounts ends
 * every other account's session, each with its own cookie, then the active
 * one through the app's sign-out. When one refuses, it stops there and says
 * so, with the active account still signed in and the sheet still open.
 */
export function DeviceAccounts({ signOutOthers }: { signOutOthers: () => Promise<void> }) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { accounts, active } = useDeviceAccounts();
  const change = useAccountChange();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const logout = useAccountSignOut({ onSuccess: () => router.replace('/') });
  const full = !deviceAccounts.canAdd();
  const busy = leaving || logout.isPending;
  const failure = error ?? logout.error;

  const signOutEverywhere = async () => {
    setLeaving(true);
    setError(null);
    try {
      await signOutOthers();
    } catch (refused) {
      setError(refused);
      return;
    } finally {
      setLeaving(false);
    }
    logout.mutate();
  };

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
              onPress={() => change(() => deviceAccounts.switchTo(account.slot))}
            />
            <Separator />
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: full || busy }}
          disabled={full || busy}
          onPress={async () => {
            await change(() => {
              deviceAccounts.beginAdd();
            });
            router.replace('/(auth)/welcome');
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
              onPress={signOutEverywhere}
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
      {failure ? (
        <View className="px-1">
          <Text role="alert" variant="caption" tone="destructive">
            {resolveError(failure, t('auth.deviceAccounts.signOutAllFailed')).message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
