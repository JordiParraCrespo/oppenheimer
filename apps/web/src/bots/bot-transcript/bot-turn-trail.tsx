import { IconButton, MessageTrail } from '@oppenheimer/design-system-web';
import { RotateCcw } from '@oppenheimer/design-system-web/icons';
import type { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import { CopyTextButton, MessageReactButton, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { type ChatTurnBlock, replyText, type TrailView } from '../lib/chat-turns';
import { trailMeta } from './lib/trail-meta';

/** A trail shown only while the turn is hovered or holds focus (`TrailView`'s `onHover`). */
const ON_HOVER =
  'opacity-0 transition-opacity duration-fast group-hover/turn:opacity-100 group-focus-within/turn:opacity-100';

/**
 * What an ended turn trails: a reaction to the bot's last words, copy of the
 * whole answer, Retry on the newest turn (a failed one offers it in
 * `BotTurnFailure` instead), and the words `view` allows (`trailMeta`).
 */
export function BotTurnTrail({
  block,
  turn,
  view,
  onRetry,
  retrying,
  onReact,
}: {
  block: ChatTurnBlock;
  turn: BotTurnEntity;
  view: TrailView;
  onRetry?: () => void;
  retrying: boolean;
  onReact?: (messageId: string, emoji: string | null) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const text = replyText(block);
  const lastWords = [...block.answer]
    .reverse()
    .find((message) => message.role === 'assistant' && message.content);

  return (
    <MessageTrail
      className={view.actions === 'onHover' ? ON_HOVER : undefined}
      actions={
        <>
          {lastWords && onReact ? (
            <MessageReactButton
              align="start"
              selected={lastWords.reaction}
              onReact={(emoji) => onReact(lastWords.id, emoji)}
            />
          ) : null}
          {text ? <CopyTextButton text={text} label={t('bots.chat.copyReply')} /> : null}
          {onRetry && turn.status !== 'failed' ? (
            <IconButton
              size="xs"
              shape="square"
              aria-label={t('bots.chat.retry')}
              title={t('bots.chat.retry')}
              disabled={retrying}
              onClick={onRetry}
            >
              <RotateCcw aria-hidden />
            </IconButton>
          ) : null}
        </>
      }
      meta={trailMeta(view.meta, turn, { t, locale })}
    />
  );
}
