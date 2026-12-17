import { Button } from '@oppenheimer/design-system-mobile/button';
import { ExpoImage } from '@oppenheimer/design-system-mobile/expo-image';
import { Glass } from '@oppenheimer/design-system-mobile/glass';
import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { Mail } from '@oppenheimer/design-system-mobile/icons';
import { Separator } from '@oppenheimer/design-system-mobile/separator';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { useAccountChange } from '@oppenheimer/frontend-core/react';
import {
  AuthLink,
  authControlClass,
  DeviceAccountRow,
  deviceAccounts,
  SocialLoginButtons,
  useDeviceAccounts,
} from '@oppenheimer/frontend-mobile';
import { Link, useRouter } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { Trans, useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const portrait = require('../../../assets/imagery/oppenheimer-portrait.webp');

/**
 * The first screen signed out: the portrait full bleed, and over it one card
 * with every way in. The providers the deployment has are buttons; email is
 * a screen of its own. Terms and Privacy are the console's pages, opened in
 * the system browser.
 *
 * With other accounts signed in on the phone (adding one, or one whose
 * session ended), they are listed first: pressing one goes back to it, and a
 * sign-in here lands in the slot the app is on, so an account that was
 * signed out is signed in again where it was.
 */
export function WelcomeScreen({ webUrl }: { webUrl: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { accounts, active, current } = useDeviceAccounts();
  const change = useAccountChange();
  const others = accounts.filter((account) => account.slot !== active);

  return (
    <View className="flex-1 bg-surface-inverse">
      <ExpoImage
        source={portrait}
        accessibilityLabel={t('auth.art.slides.portrait.alt')}
        contentFit="cover"
        contentPosition={{ left: '50%', top: '18%' }}
        className="absolute inset-0"
      />
      <SafeAreaView className="flex-1 justify-between px-2.5 pb-2">
        <View className="h-11 flex-row items-center justify-between px-2.5">
          <Text variant="h3" tone="inverse">
            {t('common.appName')}
          </Text>
          <Glass className="rounded-full px-3 py-1.5">
            <Text variant="caption" tone="default">
              {t('auth.art.slides.portrait.caption')}
            </Text>
          </Glass>
        </View>

        <Glass className="gap-4 rounded-3xl px-4 pb-4 pt-5">
          <View className="gap-1.5">
            <Text variant="largeTitle">{t('auth.login.title')}</Text>
            <Text variant="subhead">
              {current?.expired
                ? t('auth.deviceAccounts.signInAgainAs', { email: current.email })
                : t('auth.login.description')}
            </Text>
          </View>
          {others.length > 0 ? (
            <View className="overflow-hidden rounded-2xl bg-card">
              {others.map((account, index) => (
                <View key={account.slot}>
                  {index > 0 ? <Separator /> : null}
                  <DeviceAccountRow
                    account={account}
                    onPress={async () => {
                      await change(() => deviceAccounts.switchTo(account.slot));
                      router.replace('/');
                    }}
                  />
                </View>
              ))}
            </View>
          ) : null}
          <View className="gap-2.5">
            <SocialLoginButtons divider={false} onSuccess={() => router.replace('/(app)')} />
            <Link href="/(auth)/login" asChild>
              <Button variant="ghost" className={authControlClass}>
                <Icon as={Mail} size={17} />
                <Text>{t('auth.login.continueWithEmail')}</Text>
              </Button>
            </Link>
          </View>
          <Text variant="caption">
            <Trans
              i18nKey="auth.legal"
              components={{
                terms: <AuthLink onPress={() => openBrowserAsync(`${webUrl}/terms`)} />,
                privacy: <AuthLink onPress={() => openBrowserAsync(`${webUrl}/privacy`)} />,
              }}
            />
          </Text>
        </Glass>
      </SafeAreaView>
    </View>
  );
}
