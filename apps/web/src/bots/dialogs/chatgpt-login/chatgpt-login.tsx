import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import { useChatgptLogin } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ChatgptLoginAction } from './chatgpt-login-action';
import { ChatgptLoginCode } from './chatgpt-login-code';

/**
 * Connect ChatGPT: the device sign-in the Codex CLI runs. Opening the dialog
 * asks for a code; the person types it on OpenAI's page and approves, and
 * the dialog says so once the workspace's sign-in is stored. A code that
 * lapses is replaced on request, never on its own.
 */
export function ChatgptLoginDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { login, state, isStarting, error, restart } = useChatgptLogin();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('settings.modelProviders.chatgpt.title')}</DialogTitle>
          <DialogDescription>{t('settings.modelProviders.chatgpt.description')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4 pb-2">
            <ErrorAlert error={error} fallback={t('settings.modelProviders.chatgpt.failed')} />
            <ChatgptLoginCode state={state} login={login} isStarting={isStarting} />
          </div>
        </DialogBody>
        <DialogFooter>
          <ChatgptLoginAction
            state={state}
            login={login}
            isStarting={isStarting}
            error={error}
            onRestart={restart}
            onClose={onClose}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
