import { Launcher, LauncherItem } from '@oppenheimer/design-system-web';
import { BotIcon, PanelsTopLeftIcon, SparklesIcon } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** A side chat the launcher can slide to the pick of. */
export type SideChat = 'agent' | 'session' | 'bot';

/** The launcher's Side chats: another agent in this worktree, another session, a bot. */
export function SideChatsList({
  terminals,
  bots,
  onPick,
}: {
  /** Whether this session's host can open windows: another agent runs in one. */
  terminals: boolean;
  bots: boolean;
  onPick: (chat: SideChat) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 flex-col justify-center pb-12">
      <Launcher aria-label={t('sessions.side.launcher.sideChats')}>
        {terminals ? (
          <LauncherItem
            icon={<SparklesIcon />}
            detail={t('sessions.side.launcher.agentDetail')}
            onClick={() => onPick('agent')}
          >
            {t('sessions.side.launcher.agent')}
          </LauncherItem>
        ) : null}
        <LauncherItem
          icon={<PanelsTopLeftIcon />}
          detail={t('sessions.side.launcher.sessionDetail')}
          onClick={() => onPick('session')}
        >
          {t('sessions.side.launcher.session')}
        </LauncherItem>
        {bots ? (
          <LauncherItem icon={<BotIcon />} onClick={() => onPick('bot')}>
            {t('sessions.side.launcher.bot')}
          </LauncherItem>
        ) : null}
      </Launcher>
    </div>
  );
}
