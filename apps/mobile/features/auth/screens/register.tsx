import { Text } from '@oppenheimer/design-system-mobile/text';
import { useRegister } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage, useSessionRestore } from '@oppenheimer/frontend-core/react';
import {
  AuthDivider,
  AuthFooterNote,
  AuthLayout,
  AuthLink,
  AuthSubtitle,
  AuthTitle,
  SocialLoginButtons,
} from '@oppenheimer/frontend-mobile';
import { Link, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { RegisterForm } from '../forms/register-form';

/**
 * Create account, as the console makes one: sign-up provisions the account
 * and a workspace in one go, and the next step names the workspace. The
 * providers here are the one place a provider identity may become an
 * account (`intent="sign-up"`).
 */
export function RegisterScreen() {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const toWorkspace = () => router.replace('/onboarding/workspace');
  // Read again before going on, as after any sign-in: the signed-in screens
  // wait on the session read, and a sign-up does not make it on its own.
  const session = useSessionRestore({ enabled: false });
  const { mutate, isPending, error, reset } = useRegister({
    onSuccess: async () => {
      await session.refetch();
      toWorkspace();
    },
  });

  return (
    <AuthLayout
      footer={
        <AuthFooterNote>
          <Text variant="muted">{t('auth.register.hasAccount')}</Text>
          <Link href="/(auth)/login" asChild>
            <Pressable>
              <AuthLink>{t('auth.register.signIn')}</AuthLink>
            </Pressable>
          </Link>
        </AuthFooterNote>
      }
    >
      <View className="gap-1.5">
        <AuthTitle>{t('auth.register.title')}</AuthTitle>
        <AuthSubtitle>{t('auth.register.phoneDescription')}</AuthSubtitle>
      </View>

      <View>
        <SocialLoginButtons
          divider={false}
          intent="sign-up"
          disabled={isPending}
          onSuccess={toWorkspace}
        />
        <AuthDivider label={t('common.or')} />
        <RegisterForm
          isPending={isPending}
          error={error ? resolveError(error, t('auth.register.failed')).message : undefined}
          onEdit={reset}
          onSubmit={(values) => mutate(values)}
        />
      </View>
    </AuthLayout>
  );
}
