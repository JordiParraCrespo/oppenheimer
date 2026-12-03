import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useZodResolver } from '@oppenheimer/frontend-web';
import {
  BOT_GROUP_CHAT_NAME_MAX,
  type CreateBotGroupChatDto,
  createBotGroupChatSchema,
} from '@oppenheimer/shared/schemas/bot-group-chat';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { GroupChatMembersField } from '@/features/bots/components/group-chat-members-field';

/**
 * New group chat's two fields: the room's name and its bots, two to eight,
 * picked in the order they answer in. Props in, the room out.
 */
export function NewGroupChatForm({
  bots,
  botsLoading,
  botsFailed,
  isPending,
  onSubmit,
  onCancel,
}: {
  bots: readonly BotEntity[];
  botsLoading: boolean;
  botsFailed: boolean;
  isPending: boolean;
  onSubmit: (values: CreateBotGroupChatDto) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { register, control, handleSubmit, formState } = useForm<CreateBotGroupChatDto>({
    resolver: useZodResolver(createBotGroupChatSchema),
    defaultValues: { name: '', botIds: [] },
  });
  const { errors } = formState;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="group-chat-name">{t('bots.groupChat.form.name')}</FieldLabel>
        <Input
          {...register('name')}
          id="group-chat-name"
          placeholder={t('bots.groupChat.form.namePlaceholder')}
          maxLength={BOT_GROUP_CHAT_NAME_MAX}
          autoComplete="off"
          autoFocus
          aria-invalid={Boolean(errors.name)}
          disabled={isPending}
        />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.botIds)}>
        <FieldLabel>{t('bots.groupChat.form.members')}</FieldLabel>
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
        <Button type="submit" pending={isPending} pendingLabel={t('bots.groupChat.new.creating')}>
          {t('bots.groupChat.new.create')}
        </Button>
      </div>
    </form>
  );
}
