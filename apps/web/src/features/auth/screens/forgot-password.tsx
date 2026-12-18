import { Button, Link } from '@oppenheimer/design-system-web';
import { useErrorMessage, useForgotPassword } from '@oppenheimer/frontend-core/react';
import {
  AuthBackLink,
  AuthFooterNote,
  AuthSubtitle,
  AuthTitle,
  ErrorAlert,
  notifySuccess,
} from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ForgotPasswordForm } from '@/features/auth/forms/forgot-password-form';
import { addAccountSearch } from '@/features/auth/lib/search';

/**
 * Two artboards, one screen: the request form, then "Check your email" once
 * an address has been submitted. Held locally rather than read off the
 * mutation so "use a different address" can walk the screen back without the
 * success flag dragging it forward again.
 *
 * The first send needs no toast: the screen turns into "Check your email".
 * Resend leaves the screen exactly as it was, so it says the email went.
 */
export function ForgotPasswordScreen({
  adding = false,
}: {
  /** Reached from Add another account: the way back keeps it. */
  adding?: boolean;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { mutate, isPending, error } = useForgotPassword();
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <>
        <AuthTitle>{t('auth.forgotPassword.successTitle')}</AuthTitle>
        <AuthSubtitle>
          <Trans
            i18nKey="auth.forgotPassword.sentMessage"
            values={{ email: sentTo }}
            components={{ address: <span className="figures text-fg" /> }}
          />
        </AuthSubtitle>

        {/* A failed Resend stays on this view: the form it came from is gone. */}
        <ErrorAlert error={error} fallback={t('auth.forgotPassword.resendFailed')} />

        <Button
          variant="secondary"
          size="lg"
          block
          onClick={() => mutate(sentTo, { onSuccess: () => notifySuccess('emailResent') })}
          pending={isPending}
          pendingLabel={t('auth.forgotPassword.submitting')}
        >
          {t('auth.forgotPassword.resend')}
        </Button>

        <AuthFooterNote>
          <Link render={<button type="button" onClick={() => setSentTo(null)} />}>
            {t('auth.forgotPassword.differentAddress')}
          </Link>
        </AuthFooterNote>
        <AuthBackLink search={addAccountSearch(adding)} />
      </>
    );
  }

  return (
    <>
      <AuthTitle>{t('auth.forgotPassword.title')}</AuthTitle>
      <AuthSubtitle>{t('auth.forgotPassword.description')}</AuthSubtitle>

      <ForgotPasswordForm
        isPending={isPending}
        error={error ? resolveError(error, t('auth.forgotPassword.error')) : undefined}
        onSubmit={({ email }) => mutate(email, { onSuccess: () => setSentTo(email) })}
      />

      <AuthBackLink search={addAccountSearch(adding)} />
    </>
  );
}
