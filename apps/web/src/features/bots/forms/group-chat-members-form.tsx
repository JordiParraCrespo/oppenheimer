import { Button, Field, FieldDescription, FieldError } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useZodResolver } from '@oppenheimer/frontend-web';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { GroupChatMembersField } from '@/features/bots/components/group-chat-members-field';
import {
  type GroupChatMembers,
  groupChatMembersSchema,
} from '@/features/bots/lib/group-chat-forms';

/** Edit members: the room's bots, seeded with who is in it, in its answer order. */
export function GroupChatMembersForm({
  botIds,
  bots,
  botsLoading,
  botsFailed,
  isPending,
  onSubmit,
  onCancel,
}: {
  botIds: readonly string[];
  bots: readonly BotEntity[];
  botsLoading: boolean;
  botsFailed: boolean;
  isPending: boolean;
  onSubmit: (values: GroupChatMembers) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { control, handleSubmit, formState } = useForm<GroupChatMembers>({
    resolver: useZodResolver(groupChatMembersSchema),
    defaultValues: { botIds: [...botIds] },
  });
  const { errors } = formState;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
      <Field data-invalid={Boolean(errors.botIds)}>
        <Controller
          control={control}
          name="botIds"
          render={({ field }) => (
            <GroupChatMembersField
              value={field.value}
              onChange={field.onChange}
              bots={bots}
              loading={botsLoading}
              failed={botsFailed}
              disabled={isPending}
            />
          )}
        />
        <FieldDescription>{t('bots.groupChat.form.membersHint')}</FieldDescription>
        <FieldError errors={[errors.botIds]} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={isPending}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={isPending} pendingLabel={t('bots.groupChat.members.saving')}>
          {t('bots.groupChat.members.save')}
        </Button>
      </div>
    </form>
  );
}
