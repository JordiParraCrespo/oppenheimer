import { BotAvatar, Chip, ChipSelect, IconButton } from '@oppenheimer/design-system-web';
import { Plus, X } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { BOT_GROUP_CHAT_MEMBERS_MAX } from '@oppenheimer/shared/schemas/bot-group-chat';
import { useTranslation } from 'react-i18next';
import { groupChatMembers } from '@/features/bots/lib/group-chat';

/**
 * Who is in a group chat, as a field: the bots picked so far, in the order
 * they were picked (the room's answer order), each with its own Remove,
 * then a searchable chip that adds one of the reader's other bots. Once the
 * room is full the chip says so and adds no more. The bots are the caller's
 * read; while it loads, or if it failed, the chip says so in its popup.
 */
export function GroupChatMembersField({
  value,
  onChange,
  bots,
  loading,
  failed,
  disabled,
}: {
  /** The picked bots' ids, in answer order. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  bots: readonly BotEntity[];
  loading: boolean;
  failed: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const picked = groupChatMembers(value, bots);
  const full = value.length >= BOT_GROUP_CHAT_MEMBERS_MAX;
  const options = bots
    .filter((bot) => !value.includes(bot.id))
    .map((bot) => ({
      value: bot.id,
      label: bot.name,
      description: bot.description || undefined,
      leading: <BotAvatar option={{ initials: bot.initials }} size={15} face={bot.face} />,
    }));

  return (
    <div className="flex flex-col gap-2">
      {picked.length > 0 ? (
        <ol className="flex flex-wrap gap-1.5">
          {picked.map((bot) => (
            <li key={bot.id} className="flex">
              <Chip
                icon={<BotAvatar option={{ initials: bot.initials }} size={16} face={bot.face} />}
              >
                {bot.name}
                <IconButton
                  size="xs"
                  aria-label={t('bots.groupChat.form.remove', { name: bot.name })}
                  disabled={disabled}
                  onClick={() => onChange(value.filter((id) => id !== bot.id))}
                  className="-mr-1.5"
                >
                  <X />
                </IconButton>
              </Chip>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="flex">
        <ChipSelect
          aria-label={t('bots.groupChat.form.add')}
          options={options}
          value={null}
          onValueChange={(id) => onChange([...value, id])}
          icon={<Plus />}
          placeholder={full ? t('bots.groupChat.form.full') : t('bots.groupChat.form.add')}
          searchPlaceholder={t('bots.groupChat.form.search')}
          emptyText={
            failed
              ? t('bots.groupChat.form.loadFailed')
              : bots.length === 0
                ? t('bots.groupChat.form.none')
                : t('bots.groupChat.form.noMatch')
          }
          loading={loading}
          loadingText={t('bots.groupChat.form.loading')}
          disabled={disabled || full}
        />
      </div>
    </div>
  );
}
