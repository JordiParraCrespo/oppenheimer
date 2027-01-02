import { useTranslation } from 'react-i18next';

/** The name of a run that only looked around: "Exploring" while the agent is still at it, "Explored" after. */
export function ChatExploredTitle({ live }: { live: boolean }) {
  const { t } = useTranslation();
  return live ? (
    <span className="motion-safe:animate-shimmer">{t('common.chat.tools.exploring')}</span>
  ) : (
    t('common.chat.tools.explored')
  );
}
