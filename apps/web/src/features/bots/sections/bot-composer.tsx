import { ChatComposer, DropZone, FieldError } from '@oppenheimer/design-system-web';
import { type BotWaitingMessage, isSendingBotTurn } from '@oppenheimer/frontend-consumer';
import {
  type SendBotMessageVariables,
  useBotActiveTurn,
  useBotGoal,
  useBotLoop,
  useBotWaitingMessages,
  useCancelBotTurn,
  useModelProviders,
  useSendBotMessage,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import {
  ComposerEmojiBox,
  ComposerEmojiButton,
  dictateInto,
  dictationSlots,
  ErrorAlert,
  useDictation,
} from '@oppenheimer/frontend-web';
import {
  BOT_MESSAGE_MAX,
  BOT_PROVIDER_CATALOG,
  type BotProvider,
  botModelOf,
  botTakesImages,
} from '@oppenheimer/shared/schemas/bot';
import { useNavigate } from '@tanstack/react-router';
import type { ClipboardEvent, KeyboardEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotComposerImage } from '@/features/bots/components/bot-composer-image';
import { BotMentionMenu } from '@/features/bots/components/bot-mention-menu';
import { BotPaneDrop } from '@/features/bots/components/bot-pane-drop';
import { BotSlashMenu } from '@/features/bots/components/bot-slash-menu';
import { useBotDraft } from '@/features/bots/hooks/use-bot-draft';
import { useBotImages } from '@/features/bots/hooks/use-bot-images';
import { useBotPastes } from '@/features/bots/hooks/use-bot-pastes';
import { useBuiltInCommand } from '@/features/bots/hooks/use-built-in-command';
import { useComposerFocus } from '@/features/bots/hooks/use-composer-focus';
import { useComposerSuggestion } from '@/features/bots/hooks/use-composer-suggestion';
import { useEscapeToStop } from '@/features/bots/hooks/use-escape-to-stop';
import { useMentionMenu } from '@/features/bots/hooks/use-mention-menu';
import { useSentHistory } from '@/features/bots/hooks/use-sent-history';
import { useSlashMenu } from '@/features/bots/hooks/use-slash-menu';
import {
  botDraft,
  fillBotDraft,
  returnToBotDraft,
  setBotDraft,
} from '@/features/bots/lib/bot-drafts';
import { BOT_IMAGE_ACCEPT, type HeldImage, heldImagesBlock } from '@/features/bots/lib/bot-images';
import { composerTopOf } from '@/features/bots/lib/composer-top';
import { placeholderKey } from '@/features/bots/lib/idle-placeholder';
import { leadingCommand } from '@/features/bots/lib/slash-menu';
import { BotComposerTop } from '@/features/bots/sections/bot-composer-top';

/**
 * The bot's composer. Send says it to the bot; while a turn is queued or
 * running the button is Stop until something is written. While a turn runs,
 * Enter steers it (Codex's `turn/steer`): the turn takes the message at its
 * next tool call, and runs it after itself if it reaches none; Alt+Enter
 * queues it for after instead, and a message with images always waits,
 * since the running turn would not read them. Escape stops the turn, as
 * Stop does, unless another field or an open menu takes it; beside a
 * session, only from inside the box (`useEscapeToStop`). Each message
 * waiting shows over the box (`ChatQueuedRow`), a steer marked as one: Remove takes it
 * back, Edit takes it back into the field, and the first one's Send now
 * stops the turn under way so it runs next. A message that carried images is not taken back to edit: they were
 * sent once and the field cannot hold them again. A provider with no key in the workspace keeps
 * send off and says where to add one, fused to the top of the box. It owns
 * the draft alone: the chips in `tools` and `engine` are elements its parent
 * made, so a keystroke renders the field and none of them. The draft is
 * kept per bot (`bot-drafts`), so it survives leaving the chat, and a
 * picked `/` command can fill it; the field takes focus on open and
 * after a fill. Enter sends, Shift+Enter starts a new line. The mic dictates
 * into the draft (`useDictation`), added to its end, to be read before it is
 * sent. A draft that is a `/` command being typed opens the menu of the
 * skills it can run over the box (`useSlashMenu`); picking one writes
 * `/<name> ` for its input to follow, and a draft that starts with a command
 * shows it marked, as the sent message will. An `@` being typed at the end of
 * the draft opens the menu of the workspace's other bots (`useMentionMenu`);
 * picking one writes `@<name> `, so the bot knows which one to message or
 * ask. With the menu shut, Up at the start of
 * the field brings back what you sent before and Down walks back to your
 * draft (`useSentHistory`); while it does, the box's caption says which
 * one ("History 1/2").
 *
 * Once the bot has answered and the field is empty, it offers a guess at
 * what you will write next, greyed out where the placeholder is, the way
 * Claude Code does (`useComposerSuggestion`): Tab writes it into the field, to
 * send as it is or to edit first; typing anything else ignores it.
 *
 * Images ride the message: the paperclip, a paste, or a drop holds them as
 * tiles over the text, each uploaded at once (`useBotImages`). On the bot's
 * own page a drop anywhere on the pane counts (`BotPaneDrop`); beside a
 * session, only one on the box. A message may be images alone. A file it
 * will not hold, or one the API refused, is said under the field; while one
 * uploads or failed, or the bot's model reads no images, send is off and
 * says why, and nothing written is lost.
 *
 * A long paste (over 1,000 characters or 10 lines) goes into the field as one
 * label, `[Pasted text #1 +1000 lines]`, the way Claude Code and Codex hold
 * one: the field stays readable around it, and the send puts the text back
 * in the label's place (`useBotPastes`). Backspace or Delete takes a label out
 * whole. A message longer than the bot takes keeps send off and says so.
 * A built-in command the console runs itself (`/goal clear`, `/loop stop`, `/usage`, which
 * puts the usage card in the chat) sends nothing,
 * and one that cannot be sent as typed (`/goal` with no condition) keeps send
 * off and says why on the box's top edge (`useBuiltInCommand`).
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
  const navigate = useNavigate();
  const [draft, setDraft] = useBotDraft(botId);
  const [roll] = useState(Math.random);
  const field = useComposerFocus(botId);
  const slash = useSlashMenu(botId, draft, (next) => fillBotDraft(botId, next));
  const mention = useMentionMenu(botId, draft, (next) => fillBotDraft(botId, next));
  const recall = useSentHistory(botId, draft, setDraft);
  const pastes = useBotPastes(botId, draft, setDraft);
  const active = useBotActiveTurn(botId);
  // How many wait decides whether the queue takes the top edge; `BotComposerTop` draws them.
  const waiting = useBotWaitingMessages(botId).length;
  const { data: keyed } = useModelProviders({
    select: (rows) => rows.find((row) => row.provider === provider)?.configured,
  });
  const providerLabel = BOT_PROVIDER_CATALOG[provider].label;
  const takesImages = botTakesImages(provider);
  const modelLabel = botModelOf(provider, model)?.label ?? providerLabel;
  const images = useBotImages(botId, takesImages, modelLabel);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // The images each send took off the composer, to hold again if the API refuses it.
  const heldFor = useRef(new WeakMap<SendBotMessageVariables, readonly HeldImage[]>());
  const send = useSendBotMessage({
    onError: (_error, sent) => {
      returnToBotDraft(sent.id, sent.content);
      images.restore(heldFor.current.get(sent) ?? []);
    },
  });
  const cancel = useCancelBotTurn();
  const builtIn = useBuiltInCommand(botId, draft);
  // Whether there is a goal or a loop decides whether the box has a top edge (`BotComposerTop` draws it).
  const { data: goal } = useBotGoal(botId);
  const { data: loop } = useBotLoop(botId);
  const noKey = keyed === false ? t('bots.chat.noKey', { provider: providerLabel }) : undefined;
  const imagesBlock = heldImagesBlock(images.images, takesImages);
  const length = pastes.content.trim().length;
  const tooLong =
    length > BOT_MESSAGE_MAX ? t('bots.chat.tooLong', { length, max: BOT_MESSAGE_MAX }) : undefined;
  const blocked =
    noKey ??
    tooLong ??
    (imagesBlock ? t(`bots.chat.images.${imagesBlock}`, { model: modelLabel }) : undefined) ??
    builtIn.notice;
  const failure = send.error ?? cancel.error ?? builtIn.error;
  const running = active?.status === 'running';
  const suggested = useComposerSuggestion(botId, field, {
    busy: active !== null || send.isPending || waiting > 0,
    draft,
    images: images.images.length,
    notice: Boolean(builtIn.notice),
  });
  const message = (steer: boolean) => ({
    id: botId,
    content: pastes.content,
    attachments: images.images.flatMap((image) => (image.attachment ? [image.attachment] : [])),
    steer: steer && images.images.length === 0,
  });
  const dictation = useDictation({
    voice: useVoiceDictation(() => [name]),
    onText: dictateInto((next) => setBotDraft(botId, next(botDraft(botId)))),
  });

  // A turn drawn for a send the API has not answered has no id there yet: Stop and Edit wait for it.
  function stopTurn(turnId: string) {
    if (!isSendingBotTurn(turnId)) cancel.mutate({ id: botId, turnId });
  }

  // On its own page the chat is the screen; beside a session, only its box is the bot's.
  useEscapeToStop(field, dropsOn === 'box' ? box : null, active ? () => stopTurn(active.id) : null);

  // Edit: the waiting turn is called off, and its words come back into the field.
  function takeBack(message: BotWaitingMessage) {
    if (isSendingBotTurn(message.turnId)) return;
    cancel.mutate(
      { id: botId, turnId: message.turnId },
      {
        onSuccess: () => returnToBotDraft(botId, message.text),
      },
    );
  }

  // A built-in the console runs itself (`/goal clear`) sends the bot nothing.
  // A send leaves the field at once, drawn in the chat before the API answers;
  // a refusal puts its words and images back, in front of anything written since.
  function submit(steer: boolean) {
    recall.reset();
    if (builtIn.runLocally(() => setBotDraft(botId, ''))) return;
    const sent = message(steer);
    heldFor.current.set(sent, images.images);
    setBotDraft(botId, '');
    pastes.clear();
    images.clear();
    send.mutate(sent);
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    // Text pasted with an image still lands in the field, as itself or as a long paste's label.
    const pasted = Array.from(event.clipboardData.files);
    if (pasted.length > 0) images.hold(pasted);
    pastes.onPaste(event);
  }

  // A long paste's label is taken out whole first, then Tab takes the
  // suggestion; the rest of the keys belong to the `/` or `@` menu while one
  // is open, else to the walk through what you sent. Only keys typed in the
  // field drive a menu: Enter on the recorder's Stop stays the recorder's.
  function onKeyDownCapture(event: KeyboardEvent<HTMLDivElement>) {
    if (pastes.onKeyDownCapture(event)) return;
    if (suggested.onKeyDownCapture(event)) return;
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    if (slash.open) slash.onKeyDownCapture(event);
    else if (mention.open) mention.onKeyDownCapture(event);
    else recall.onKeyDownCapture(event);
  }

  const top = composerTopOf({
    waiting,
    noKey: Boolean(noKey),
    command: Boolean(builtIn.notice),
    goal: Boolean(goal),
    loop: Boolean(loop),
  });

  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        accept={BOT_IMAGE_ACCEPT}
        className="hidden"
        aria-label={t('bots.chat.images.attach')}
        onChange={(event) => {
          const picked = Array.from(event.currentTarget.files ?? []);
          // Cleared so choosing the same file again still fires a change.
          event.currentTarget.value = '';
          images.hold(picked);
        }}
      />
      <ErrorAlert
        error={failure}
        fallback={
          send.error
            ? t('bots.chat.sendFailed')
            : builtIn.error
              ? builtIn.failure
              : t('bots.chat.stopFailed')
        }
        onDismiss={() => {
          send.reset();
          cancel.reset();
          builtIn.reset();
        }}
      />
      <ComposerEmojiBox ref={box} draft={draft} setDraft={setDraft} kept>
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
            onStop={() => active && stopTurn(active.id)}
            busy={
              (active !== null || send.isPending) &&
              draft.trim() === '' &&
              images.images.length === 0
            }
            caption={recall.at ? t('bots.chat.history', recall.at) : undefined}
            sendBlockedReason={blocked}
            allowEmpty={images.images.length > 0}
            onAttach={() => picker.current?.click()}
            emoji={<ComposerEmojiButton draft={draft} setDraft={setDraft} />}
            onPaste={onPaste}
            attachments={
              images.images.length > 0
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
                  runningTurnId={active?.status === 'running' ? active.id : null}
                  noKey={noKey}
                  notice={builtIn.notice}
                  onAddKey={() => navigate({ to: '/settings/model-providers' })}
                  onCancel={stopTurn}
                  onTakeBack={takeBack}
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
