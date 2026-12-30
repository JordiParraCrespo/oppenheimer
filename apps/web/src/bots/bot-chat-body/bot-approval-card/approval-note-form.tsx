import {
  Button,
  Field,
  FieldError,
  FieldLabel,
  QuestionOwnAnswer,
} from '@oppenheimer/design-system-web';
import {
  DictationField,
  dictateIntoField,
  useZodResolver,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { type DenyBotApprovalDto, denyBotApprovalSchema } from '@oppenheimer/shared/schemas/bot';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/**
 * Deny, with what the person adds: why not, or what the bot should do
 * instead. The note is optional; the bot is told it with the no. It can be
 * dictated.
 */
export function ApprovalNoteForm({
  name,
  voice,
  isPending,
  onSubmit,
  onCancel,
}: {
  name: string;
  voice: VoiceInput;
  isPending: boolean;
  onSubmit: (values: DenyBotApprovalDto) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    setFocus,
    formState: { errors },
  } = useForm<DenyBotApprovalDto>({
    resolver: useZodResolver(denyBotApprovalSchema),
    defaultValues: { note: '' },
  });

  // The field keeps the focus while the note is on its way, so a refused one is gone on with.
  const send = handleSubmit((values) => {
    setFocus('note');
    onSubmit(values);
  });

  return (
    <form onSubmit={send} noValidate className="flex w-full flex-col gap-3">
      <Field data-invalid={Boolean(errors.note)}>
        <FieldLabel htmlFor="approval-note">
          {t('bots.chat.approval.noteLabel', { name })}
        </FieldLabel>
        <DictationField voice={voice} onText={dictateIntoField({ getValues, setValue }, 'note')}>
          <QuestionOwnAnswer
            {...register('note')}
            id="approval-note"
            autoFocus
            placeholder={t('bots.chat.approval.notePlaceholder')}
            aria-invalid={Boolean(errors.note)}
            readOnly={isPending}
          />
        </DictationField>
        <FieldError errors={[errors.note]} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
          {t('bots.chat.approval.cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          pending={isPending}
          pendingLabel={t('bots.chat.approval.denying')}
        >
          {t('bots.chat.approval.deny')}
        </Button>
      </div>
    </form>
  );
}
