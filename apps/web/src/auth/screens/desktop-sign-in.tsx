import { ShieldAlert, ShieldCheck } from '@oppenheimer/design-system-web/icons';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import {
  AuthIconCircle,
  AuthSubtitle,
  AuthTitle,
  ErrorAlert,
  leaveFor,
  OAuthCallbackNotice,
  SocialLoginButtons,
} from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import {
  desktopHandover,
  desktopIntentOf,
  desktopRequestOf,
  isStaleReturn,
} from '../lib/desktop-sign-in';
import type { desktopSignInSearchSchema } from '../lib/search';

/**
 * Signing the desktop app in, in the system browser: the provider buttons, then
 * the way back to the app with a code for the account they signed in.
 */
export function DesktopSignInScreen({
  search,
}: {
  search: z.infer<typeof desktopSignInSearchSchema>;
}) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<unknown>(null);
  const request = desktopRequestOf(search);
  const intent = desktopIntentOf(search);
  const stale = isStaleReturn(failure);
  const returned = request && !search.error ? search.returned : undefined;

  useOncePer(returned, () => {
    if (!request || !returned) return;
    desktopHandover(request, { returned, intent }).then(
      // Not replaced: if the app no longer listens, the browser shows its own
      // error page, and its history still leads back to what to do next.
      (address) => leaveFor(address),
      setFailure,
    );
  });

  if (search.sent) {
    return (
      <>
        <AuthIconCircle>
          <ShieldCheck />
        </AuthIconCircle>
        <AuthTitle>{t('auth.desktop.doneTitle')}</AuthTitle>
        <AuthSubtitle>{t('auth.desktop.doneDescription')}</AuthSubtitle>
      </>
    );
  }
  if (!request || stale) {
    return (
      <>
        <AuthIconCircle>
          <ShieldAlert />
        </AuthIconCircle>
        <AuthTitle>{t('auth.desktop.invalidTitle')}</AuthTitle>
        <AuthSubtitle>
          {t(stale ? 'errors.byCode.DESKTOP_CLIENT_002' : 'auth.desktop.invalidDescription')}
        </AuthSubtitle>
      </>
    );
  }
  if (returned && !failure) {
    return (
      <>
        <AuthTitle>{t('auth.desktop.title')}</AuthTitle>
        <AuthSubtitle>
          <span role="status">{t('auth.desktop.returning')}</span>
        </AuthSubtitle>
      </>
    );
  }
  return (
    <>
      <AuthTitle>{t('auth.desktop.title')}</AuthTitle>
      <AuthSubtitle>{t('auth.desktop.description')}</AuthSubtitle>
      <ErrorAlert error={failure} fallback={t('auth.desktop.failed')} className="mb-4" />
      <OAuthCallbackNotice
        code={search.error}
        failed={t('auth.desktop.notCompleted')}
        className="mb-4"
      />
      <SocialLoginButtons intent={intent} />
    </>
  );
}
