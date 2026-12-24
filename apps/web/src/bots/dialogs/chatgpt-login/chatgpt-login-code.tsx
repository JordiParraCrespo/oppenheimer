import { Callout, CodeBlock, Skeleton, StatusDot } from '@oppenheimer/design-system-web';
import type { ChatgptLoginEntity, ChatgptLoginState } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * Where the sign-in stands: connected, its code lapsed, the code to type on
 * OpenAI's page, or the panel that code opens in while it is asked for;
 * nothing when asking for it failed.
 */
export function ChatgptLoginCode({
  state,
  login,
  isStarting,
}: {
  state: ChatgptLoginState;
  login: ChatgptLoginEntity | undefined;
  isStarting: boolean;
}) {
  const { t } = useTranslation();
  if (state === 'connected') {
    return <Callout tone="success">{t('settings.modelProviders.chatgpt.connected')}</Callout>;
  }
  if (state === 'expired') {
    return <Callout tone="warning">{t('settings.modelProviders.chatgpt.expired')}</Callout>;
  }
  if (login) {
    return (
      <>
        <p className="text-sm text-fg-muted">{t('settings.modelProviders.chatgpt.step')}</p>
        <CodeBlock
          data-testid="chatgpt-user-code"
          title={t('settings.modelProviders.chatgpt.codeTitle')}
          code={login.userCode}
          note={t('settings.modelProviders.chatgpt.expires')}
          copyLabel={t('common.copy')}
          copiedLabel={t('common.copied')}
        />
        <StatusDot state="waiting" pulse>
          {t('settings.modelProviders.chatgpt.waiting')}
        </StatusDot>
      </>
    );
  }
  if (!isStarting) return null;
  // The code panel as it opens: the step and the block's title and
  // note written, the code still to come, Copy out of reach.
  return (
    <div aria-busy className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">{t('settings.modelProviders.chatgpt.step')}</p>
      <div inert aria-hidden>
        <CodeBlock
          title={t('settings.modelProviders.chatgpt.codeTitle')}
          code=""
          note={t('settings.modelProviders.chatgpt.expires')}
          copyLabel={t('common.copy')}
          copiedLabel={t('common.copied')}
        />
      </div>
      <span aria-hidden className="flex h-5 items-center">
        <Skeleton shape="sm" className="h-3 w-48" />
      </span>
    </div>
  );
}
