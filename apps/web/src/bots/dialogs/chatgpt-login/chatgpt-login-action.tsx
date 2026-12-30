import { Button } from '@oppenheimer/design-system-web';
import type { ChatgptLoginEntity, ChatgptLoginState } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * The one next step the sign-in offers: Done once connected, a new code for
 * one that lapsed or could not be had, or OpenAI's page to type it on;
 * nothing while the first code is asked for.
 */
export function ChatgptLoginAction({
  state,
  login,
  isStarting,
  error,
  onRestart,
  onClose,
}: {
  state: ChatgptLoginState;
  login: ChatgptLoginEntity | undefined;
  isStarting: boolean;
  error: Error | null;
  onRestart: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  if (state === 'connected') {
    return <Button onClick={onClose}>{t('settings.modelProviders.chatgpt.done')}</Button>;
  }
  if (state === 'expired' || (error && !login)) {
    return (
      <Button pending={isStarting} onClick={onRestart}>
        {t('settings.modelProviders.chatgpt.newCode')}
      </Button>
    );
  }
  if (!login) return null;
  return (
    <Button render={<a href={login.verificationUrl} target="_blank" rel="noreferrer" />}>
      {t('settings.modelProviders.chatgpt.open')}
    </Button>
  );
}
