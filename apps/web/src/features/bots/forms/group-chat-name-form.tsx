import { Button, Field, FieldError, FieldLabel, Input } from '@oppenheimer/design-system-web';
import { useZodResolver } from '@oppenheimer/frontend-web';
import { BOT_GROUP_CHAT_NAME_MAX } from '@oppenheimer/shared/schemas/bot-group-chat';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { type GroupChatName, groupChatNameSchema } from '@/features/bots/lib/group-chat-forms';

/** Rename a group chat: its one field, seeded with the name it has. */
export function GroupChatNameForm({
  name,
  isPending,
  onSubmit,
  onCancel,
}: {
  name: string;
  isPending: boolean;
  onSubmit: (values: GroupChatName) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { register, handleSubmit, formState } = useForm<GroupChatName>({
    resolver: useZodResolver(groupChatNameSchema),
    defaultValues: { name },
  });
  const { errors } = formState;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="group-chat-rename">{t('bots.groupChat.form.name')}</FieldLabel>
        <Input
          {...register('name')}
          id="group-chat-rename"
          maxLength={BOT_GROUP_CHAT_NAME_MAX}
          autoComplete="off"
          autoFocus
          aria-invalid={Boolean(errors.name)}
          disabled={isPending}
        />
        <FieldError errors={[errors.name]} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={isPending}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={isPending} pendingLabel={t('bots.groupChat.rename.saving')}>
          {t('bots.groupChat.rename.save')}
        </Button>
      </div>
    </form>
  );
}
