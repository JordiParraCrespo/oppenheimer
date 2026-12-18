import { Text } from '@oppenheimer/design-system-mobile/text';
import { useErrorMessage, useLogin, useSessionRestore } from '@oppenheimer/frontend-core/react';
import {
  AuthFooterNote,
  AuthLayout,
  AuthLink,
  AuthSubtitle,
  AuthTitle,
  LoginForm,
} from '@oppenheimer/frontend-mobile';
import { Link, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

/** Sign in with an email and a password, one step past the welcome screen. */
export function LoginScreen() {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  // The session is read again before the app opens: the signed-in screens wait
  // on that read (it names the account they are keyed by and drops a previous
  // account's cache), and a sign-in does not make it on its own.
  const session = useSessionRestore({ enabled: false });
  const { mutate, isPending, error, reset } = useLogin({
    onSuccess: async () => {
      await session.refetch();
      router.replace('/(app)');
    },
  });

  return (
    <AuthLayout
      footer={
        <AuthFooterNote>
          <Text variant="muted">{t('auth.login.noAccount')}</Text>
          <Link href="/(auth)/register" asChild>
            <Pressable>
              <AuthLink>{t('auth.login.signUp')}</AuthLink>
            </Pressable>
          </Link>
        </AuthFooterNote>
      }
    >
      <View className="gap-1.5">
        <AuthTitle>{t('auth.login.emailTitle')}</AuthTitle>
        <AuthSubtitle>{t('auth.login.emailDescription')}</AuthSubtitle>
      </View>

      <LoginForm
        isPending={isPending}
        error={error ? resolveError(error, t('auth.login.invalidCredentials')).message : undefined}
        forgotPasswordLink={
          <Link href="/(auth)/forgot-password" asChild>
            <Pressable>
              <AuthLink>{t('auth.login.forgotPassword')}</AuthLink>
            </Pressable>
          </Link>
        }
        onEdit={reset}
        onSubmit={(values) => mutate(values)}
      />
    </AuthLayout>
  );
}
