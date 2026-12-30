import { type BotWaitingMessage, isSendingBotTurn } from '@oppenheimer/frontend-consumer';
import {
  type SendBotMessageVariables,
  useBotActiveTurn,
  useCancelBotTurn,
  useSendBotMessage,
} from '@oppenheimer/frontend-consumer/react';
import { type RefObject, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { returnToBotDraft, setBotDraft } from '../../lib/bot-drafts';
import type { useBotImages } from '../bot-composer-image/hooks/use-bot-images';
import type { HeldImage } from '../bot-composer-image/lib/bot-images';
import type { useBotPastes } from './use-bot-pastes';
import { useBuiltInCommand } from './use-built-in-command';
import { useEscapeToStop } from './use-escape-to-stop';

/**
 * Sending to the bot and stopping it. A send leaves the field at once, drawn
 * in the chat before the API answers; a refusal puts its words and images
 * back, in front of anything written since. `submit(true)` steers the turn
 * under way (Codex's `turn/steer`): the turn takes the message at its next
 * tool call, and runs it after itself if it reaches none; `submit(false)`
 * queues it for after. A message with images always waits, since the running
 * turn would not read them. A built-in command the console runs itself
 * (`/goal clear`, `/usage`) sends the bot nothing, and one that cannot be sent
 * as typed says why in `notice`.
 *
 * `stop` calls a turn off, as Escape does (`useEscapeToStop`, only from inside
 * `within` when there is one), and `takeBack` calls a waiting one off and
 * returns its words to the field. A turn drawn for a send the API has not
 * answered has no id there yet, so both wait for it.
 */
export function useComposerSend({
  botId,
  draft,
  pastes,
  images,
  field,
  within,
}: {
  botId: string;
  draft: string;
  pastes: ReturnType<typeof useBotPastes>;
  images: ReturnType<typeof useBotImages>;
  field: RefObject<HTMLTextAreaElement | null>;
  within: RefObject<HTMLElement | null> | null;
}) {
  const { t } = useTranslation();
  const active = useBotActiveTurn(botId);
  const builtIn = useBuiltInCommand(botId, draft);
  // The images each send took off the composer, to hold again if the API refuses it.
  const heldFor = useRef(new WeakMap<SendBotMessageVariables, readonly HeldImage[]>());
  const send = useSendBotMessage({
    onError: (_error, sent) => {
      returnToBotDraft(sent.id, sent.content);
      images.restore(heldFor.current.get(sent) ?? []);
    },
  });
  const cancel = useCancelBotTurn();

  function submit(steer: boolean) {
    if (builtIn.runLocally(() => setBotDraft(botId, ''))) return;
    const sent = {
      id: botId,
      content: pastes.content,
      attachments: images.images.flatMap((image) => (image.attachment ? [image.attachment] : [])),
      steer: steer && images.images.length === 0,
    };
    heldFor.current.set(sent, images.images);
    setBotDraft(botId, '');
    pastes.clear();
    images.clear();
    send.mutate(sent);
  }

  function stop(turnId: string) {
    if (!isSendingBotTurn(turnId)) cancel.mutate({ id: botId, turnId });
  }

  function takeBack(message: BotWaitingMessage) {
    if (isSendingBotTurn(message.turnId)) return;
    cancel.mutate(
      { id: botId, turnId: message.turnId },
      { onSuccess: () => returnToBotDraft(botId, message.text) },
    );
  }

  useEscapeToStop(field, within, active ? () => stop(active.id) : null);

  // The first request that failed, with the words for it.
  const failed = [
    { error: send.error, fallback: t('bots.chat.sendFailed') },
    { error: cancel.error, fallback: t('bots.chat.stopFailed') },
    { error: builtIn.error, fallback: builtIn.failure },
  ].find((request) => request.error);

  return {
    submit,
    stop,
    takeBack,
    /** The turn queued or running; null while the bot is idle. */
    active,
    running: active?.status === 'running',
    /** A turn is queued or running, or a send is on its way. */
    busy: active !== null || send.isPending,
    notice: builtIn.notice,
    failure: failed ?? null,
    dismissFailure: () => {
      send.reset();
      cancel.reset();
      builtIn.reset();
    },
  };
}
