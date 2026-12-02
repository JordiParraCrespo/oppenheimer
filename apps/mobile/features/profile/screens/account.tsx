import { TabScreen } from '@oppenheimer/frontend-mobile';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Appearance } from '../sections/appearance';
import { Language } from '../sections/language';
import { Menu } from '../sections/menu';
import { ProfileCard } from '../sections/profile-card';
import { SignOut } from '../sections/sign-out';

/** Who is signed in, the places the tab bar has no room for, how the app looks and reads, and the way out. */
export function AccountScreen() {
  const { t } = useTranslation();

  return (
    <TabScreen title={t('nav.account')}>
      <View className="gap-6 px-4 pt-4">
        <ProfileCard />
        <Menu />
        <Appearance />
        <Language />
        <SignOut />
      </View>
    </TabScreen>
  );
}
