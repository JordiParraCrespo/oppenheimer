import { ChatComposer, DropZone, FieldError } from '@oppenheimer/design-system-web';
import { useVoiceDictation } from '@oppenheimer/frontend-consumer/react';
import {
  ComposerEmojiBox,
  ComposerEmojiButton,
  dictateInto,
  dictationSlots,
  ErrorAlert,
  useDictation,
} from '@oppenheimer/frontend-web';
import type { BotProvider } from '@oppenheimer/shared/schemas/bot';
import type { ClipboardEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { botDraft, setBotDraft } from '../lib/bot-drafts';
import { leadingCommand } from '../lib/slash-menu';
import { BotComposerImage } from './bot-composer-image/bot-composer-image';
import { useBotImages } from './bot-composer-image/hooks/use-bot-images';
import { BotComposerTop } from './bot-composer-top/bot-composer-top';
import { BotImagePicker } from './bot-image-picker';
import { BotMentionMenu } from './bot-mention-menu/bot-mention-menu';
import { BotPaneDrop } from './bot-pane-drop';
import { BotSlashMenu } from './bot-slash-menu/bot-slash-menu';
import { useBotDraft } from './hooks/use-bot-draft';
import { useBotPastes } from './hooks/use-bot-pastes';
import { useComposerFocus } from './hooks/use-composer-focus';
import { useComposerKeys } from './hooks/use-composer-keys';
import { useComposerSend } from './hooks/use-composer-send';
import { useComposerSuggestion } from './hooks/use-composer-suggestion';
import { useComposerTop } from './hooks/use-composer-top';
import { useSendBlocked } from './hooks/use-send-blocked';
import { composerModelOf } from './lib/composer-model';
import { placeholderKey } from './lib/idle-placeholder';

/**
 * The bot's composer: the field and what sits around it. Each thing a person
 * does in it is a hook of its own, and this component hands one's answer to
 * the next: the draft and its long pastes (`useBotDraft`, `useBotPastes`), the
 * images (`useBotImages`), sending and stopping (`useComposerSend`), why it
 * cannot send (`useSendBlocked`), the box's top edge (`useComposerTop`), the
 * guess at your next message (`useComposerSuggestion`) and who takes a key
 * (`useComposerKeys`).
 *
 * It owns the draft alone: the chips in `tools` and `engine` are elements its
 * parent made, so a keystroke renders the field and none of them. The draft is
 * kept per bot (`bot-drafts`), so it survives leaving the chat.
 *
 * While a turn is queued or running the button is Stop until something is
 * written. Enter sends, or steers the turn under way; Alt+Enter queues for
 * after it; Shift+Enter starts a new line. Images come from the paperclip, a
 * paste or a drop: on the bot's own page anywhere on the pane counts
 * (`BotPaneDrop`), beside a session only the box. The mic dictates onto the
 * end of the draft, to be read before it is sent.
 */
export function BotComposer({
  botId,
  name,
  provider,
  model,
  tools,
  engine,
  dropsOn = 'pane',
}: {
  botId: string;
  name: string;
  provider: BotProvider;
  /** The bot's model; null is its provider's default. */
  model: string | null;
  tools: ReactNode;
  engine: ReactNode;
  /** Where a dropped image is taken: anywhere on the `pane`, or on the `box` alone. */
  dropsOn?: 'pane' | 'box';
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useBotDraft(botId);
  const [roll] = useState(Math.random);
  const field = useComposerFocus(botId);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const runsOn = composerModelOf(provider, model);
  const pastes = useBotPastes(botId, draft, setDraft);
  const images = useBotImages(botId, runsOn.takesImages, runsOn.label);
  const hasImages = images.images.length > 0;
  const sending = useComposerSend({
    botId,
    draft,
    pastes,
    images,
    field,
    // On its own page the chat is the screen; beside a session, only its box is the bot's.
    within: dropsOn === 'box' ? box : null,
  });
  const { active, running, notice } = sending;
  const blocked = useSendBlocked({
    provider,
    model: runsOn,
    content: pastes.content,
    images: images.images,
    notice,
  });
  const { top, queued } = useComposerTop(botId, {
    noKey: Boolean(blocked.noKey),
    command: Boolean(notice),
  });
  const suggested = useComposerSuggestion(botId, field, {
    busy: sending.busy || queued,
    draft,
    images: images.images.length,
    notice: Boolean(notice),
  });
  const { slash, mention, history, onKeyDownCapture } = useComposerKeys({
    botId,
    draft,
    setDraft,
    pastes,
    suggested,
  });
  const dictation = useDictation({
    voice: useVoiceDictation(() => [name]),
    onText: dictateInto((next) => setBotDraft(botId, next(botDraft(botId)))),
  });

  function submit(steer: boolean) {
    history.reset();
    sending.submit(steer);
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    // Text pasted with an image still lands in the field, as itself or as a long paste's label.
    const pasted = Array.from(event.clipboardData.files);
    if (pasted.length > 0) images.hold(pasted);
    pastes.onPaste(event);
  }

  return (
    <>
      <BotImagePicker ref={picker} onFiles={images.hold} />
      <ErrorAlert
        error={sending.failure?.error}
        fallback={sending.failure?.fallback ?? t('bots.chat.sendFailed')}
        onDismiss={sending.dismissFailure}
      />
      <ComposerEmojiBox ref={box} draft={draft} setDraft={setDraft}>
        {slash.groups ? (
          <BotSlashMenu
            builtIns={slash.groups.builtIns}
            skills={slash.groups.skills}
            highlighted={slash.highlighted}
            onPick={slash.pick}
          />
        ) : null}
        {mention.groups ? (
          <BotMentionMenu
            bots={mention.groups.bots}
            highlighted={mention.highlighted}
            onPick={mention.pick}
          />
        ) : null}
        {dropsOn === 'pane' ? <BotPaneDrop onFiles={images.hold} /> : null}
        <DropZone onFiles={images.hold} disabled={dropsOn === 'pane'}>
          <ChatComposer
            onKeyDownCapture={onKeyDownCapture}
            value={draft}
            command={leadingCommand(draft) ?? undefined}
            onValueChange={setDraft}
            inputRef={field}
            onSubmit={() => submit(running)}
            onAltSubmit={running ? () => submit(false) : undefined}
            onStop={() => active && sending.stop(active.id)}
            busy={sending.busy && draft.trim() === '' && !hasImages}
            caption={history.at ? t('bots.chat.history', history.at) : undefined}
            sendBlockedReason={blocked.reason}
            allowEmpty={hasImages}
            onAttach={() => picker.current?.click()}
            emoji={<ComposerEmojiButton draft={draft} setDraft={setDraft} />}
            onPaste={onPaste}
            attachments={
              hasImages
                ? images.images.map((image) => (
                    <BotComposerImage
                      key={image.key}
                      image={image}
                      onRemove={() => images.remove(image.key)}
                    />
                  ))
                : undefined
            }
            placeholder={suggested.suggestion ?? t(placeholderKey(running, roll), { name })}
            tools={tools}
            engine={engine}
            above={
              top ? (
                <BotComposerTop
                  botId={botId}
                  top={top}
                  runningTurnId={active && running ? active.id : null}
                  noKey={blocked.noKey}
                  notice={notice}
                  onCancel={sending.stop}
                  onTakeBack={sending.takeBack}
                />
              ) : undefined
            }
            dictation={dictationSlots(dictation)}
            labels={{
              send: t('bots.chat.send'),
              stop: t('bots.chat.stop'),
              attach: t('bots.chat.images.attach'),
              field: t('bots.chat.field', { name }),
            }}
          />
        </DropZone>
      </ComposerEmojiBox>
      {images.problem ? <FieldError className="mx-5">{images.problem}</FieldError> : null}
    </>
  );
}
