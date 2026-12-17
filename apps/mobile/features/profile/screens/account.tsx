import { TabScreen } from '@oppenheimer/frontend-mobile';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Appearance } from '../sections/appearance';
import { DeviceAccounts } from '../sections/device-accounts';
import { Language } from '../sections/language';
import { ProfileCard } from '../sections/profile-card';
import { SignOut } from '../sections/sign-out';

/**
 * Who is signed in, the phone's other accounts to switch to, how the app looks
 * and reads, and the way out. `signOutOthers` is the app's auth client's.
 */
export function AccountScreen({ signOutOthers }: { signOutOthers: () => Promise<void> }) {
  const { t } = useTranslation();

  return (
    <TabScreen title={t('nav.account')}>
      <View className="gap-6 px-4 pt-4">
        <ProfileCard />
        <DeviceAccounts signOutOthers={signOutOthers} />
        <Appearance />
        <Language />
        <SignOut />
      </View>
    </TabScreen>
  );
}
