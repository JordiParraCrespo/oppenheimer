import { useErrorMessage, useLogin } from '@oppenheimer/frontend-core/react';
import {
  AuthDivider,
  AuthFooterNote,
  AuthLink,
  AuthSubtitle,
  AuthTitle,
  OAuthCallbackNotice,
  SocialLoginButtons,
} from '@oppenheimer/frontend-web';
import type { LoginDto } from '@oppenheimer/shared/schemas/auth';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { LoginForm } from '@/features/auth/forms/login-form';
import { addAccountSearch } from '@/features/auth/lib/search';

export function LoginScreen({
  redirectTo,
  email,
  oauthError,
  adding = false,
}: {
  redirectTo?: string;
  /** Prefills the form for an address the reader arrived with. */
  email?: string;
  /** Better Auth's `?error=<code>` from a failed social round-trip. */
  oauthError?: string;
  /** Add another account: the tab is signed in, and this signs one more in beside it. */
  adding?: boolean;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const navigate = useNavigate();
  const { mutate, isPending, error } = useLogin();

  const onSubmit = (values: LoginDto) => {
    // The social banner describes the round-trip that just failed, not this
    // attempt. Drop it from the URL as the password attempt starts, or the two
    // failures stack and the reader cannot tell which one they are looking at.
    if (oauthError) {
      navigate({ to: '/login', search: (prev) => ({ ...prev, error: undefined }), replace: true });
    }

    mutate(values, {
      onSuccess: () => {
        // The tab is on the account just signed in, which starts on Sessions.
        if (adding) {
          navigate({ to: '/sessions' });
          return;
        }
        // Split rather than pass the whole string as `to`: the target may
        // carry search params (`/settings?section=security`), and `to` is a
        // path — everything after the `?` would be swallowed into the pathname.
        const [pathname, query] = (redirectTo ?? '/').split('?');
        navigate({
          to: pathname,
          search: Object.fromEntries(new URLSearchParams(query ?? '')),
        });
      },
    });
  };

  return (
    <>
      <AuthTitle>{adding ? t('auth.addAccount.title') : t('auth.login.title')}</AuthTitle>
      <AuthSubtitle>
        {adding ? t('auth.addAccount.description') : t('auth.login.description')}
      </AuthSubtitle>

      <OAuthCallbackNotice code={oauthError} className="mb-4" />

      <SocialLoginButtons disabled={isPending} />

      <AuthDivider />

      <LoginForm
        defaultEmail={email}
        isPending={isPending}
        error={error ? resolveError(error, t('auth.login.invalidCredentials')) : undefined}
        forgotPasswordLink={
          <AuthLink to="/forgot-password" search={addAccountSearch(adding)}>
            {t('auth.login.forgotPassword')}
          </AuthLink>
        }
        onSubmit={onSubmit}
      />

      <AuthFooterNote>
        {t('auth.login.noAccount')}{' '}
        <AuthLink to="/register" search={addAccountSearch(adding)}>
          {t('auth.login.signUp')}
        </AuthLink>
      </AuthFooterNote>
      {adding ? (
        <AuthFooterNote>
          <AuthLink to="/sessions">{t('auth.addAccount.back')}</AuthLink>
        </AuthFooterNote>
      ) : null}
    </>
  );
}
