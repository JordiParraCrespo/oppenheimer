import { ChatComposer } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { usePostBotGroupChatLine } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_GROUP_CHAT_LINE_MAX } from '@oppenheimer/shared/schemas/bot-group-chat';
import type { KeyboardEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotMentionMenu } from '@/features/bots/components/bot-mention-menu';
import { useGroupChatMentionMenu } from '@/features/bots/hooks/use-group-chat-mention-menu';
import { groupChatMentions } from '@/features/bots/lib/group-chat';

/**
 * A group chat's composer. Enter sends to the room, Shift+Enter starts a
 * new line, and neither while an IME is composing (`ChatComposer`). An `@`
 * being typed opens the menu of the room's members (`useGroupChatMentionMenu`);
 * the line is sent with the members it names, by id
 * (`groupChatMentions`), whether picked there or typed by hand. A send
 * leaves the field at once; a refusal puts the words back, unless something
 * new was written since, and says why above the box. The draft is this
 * room's alone: the screen is keyed by the room.
 */
export function BotGroupChatComposer({
  groupChatId,
  name,
  members,
}: {
  groupChatId: string;
  /** The room's name, for the field's label. */
  name: string;
  members: readonly BotEntity[];
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const mention = useGroupChatMentionMenu(members, draft, setDraft);
  const post = usePostBotGroupChatLine({
    onError: (_error, sent) =>
      setDraft((current) => (current.trim() === '' ? sent.content : current)),
  });
  const length = draft.trim().length;
  const tooLong =
    length > BOT_GROUP_CHAT_LINE_MAX
      ? t('bots.groupChat.room.tooLong', { length, max: BOT_GROUP_CHAT_LINE_MAX })
      : undefined;

  function submit() {
    const content = draft.trim();
    if (!content) return;
    post.reset();
    setDraft('');
    post.mutate({ id: groupChatId, content, mentions: groupChatMentions(content, members) });
  }

  // The menu's keys are its own while it is open, typed in the field.
  function onKeyDownCapture(event: KeyboardEvent<HTMLDivElement>) {
    if (mention.open && event.target instanceof HTMLTextAreaElement) {
      mention.onKeyDownCapture(event);
    }
  }

  return (
    <>
      <ErrorAlert
        error={post.error}
        fallback={t('bots.groupChat.room.sendFailed')}
        onDismiss={() => post.reset()}
      />
      <div className="relative">
        {mention.groups ? (
          <BotMentionMenu
            bots={mention.groups.bots}
            highlighted={mention.highlighted}
            onPick={mention.pick}
          />
        ) : null}
        <ChatComposer
          onKeyDownCapture={onKeyDownCapture}
          value={draft}
          onValueChange={setDraft}
          onSubmit={submit}
          sendBlockedReason={tooLong}
          placeholder={t('bots.groupChat.room.placeholder')}
          labels={{
            send: t('bots.groupChat.room.send'),
            field: t('bots.groupChat.room.field', { name }),
          }}
        />
      </div>
    </>
  );
}
