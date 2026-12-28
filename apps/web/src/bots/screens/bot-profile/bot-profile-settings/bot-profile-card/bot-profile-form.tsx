import {
  Field,
  FieldError,
  FieldLabel,
  Input,
  SettingsForm,
  Textarea,
} from '@oppenheimer/design-system-web';
import {
  changedFields,
  DROP_TYPED,
  ErrorAlert,
  KEEP_TYPED,
  type ResolvedErrorMessage,
  SettingsFormSaveRow,
  useZodResolver,
} from '@oppenheimer/frontend-web';
import { updateBotSchema } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

/** The Profile card's five fields as the card edits them: the shared schema's own constraints. */
const botProfileSchema = z.object({
  name: updateBotSchema.shape.name.unwrap(),
  description: updateBotSchema.shape.description.unwrap(),
  avatarColor: updateBotSchema.shape.avatarColor.unwrap(),
  avatarFace: updateBotSchema.shape.avatarFace.unwrap(),
  groupId: updateBotSchema.shape.groupId.unwrap(),
});

export type BotProfileValues = z.input<typeof botProfileSchema>;
export type BotProfileChanges = Partial<z.output<typeof botProfileSchema>>;
export type BotProfileControl = Control<BotProfileValues>;

/**
 * The Profile card as one form: Name and Description stacked, then the card's
 * other rows (`children`, handed the form's `control`: the colour, the face
 * and the sidebar group, each binding its own field), then the save row that
 * appears only when something changed and reads Saved after a save until the
 * next edit. Nothing saves before Save, which sends only the fields that
 * changed, so an unchanged group keeps its place. `values` is the saved bot: a
 * refetch updates the fields nobody edited and keeps what was typed.
 */
export function BotProfileForm({
  values,
  pending,
  saved,
  error,
  onSubmit,
  onDiscard,
  children,
}: {
  values: BotProfileValues;
  pending: boolean;
  saved: boolean;
  error?: ResolvedErrorMessage;
  /** `onSaved` takes what the save answered, so the card is clean on it. */
  onSubmit: (changes: BotProfileChanges, onSaved: (saved: BotProfileValues) => void) => void;
  onDiscard: () => void;
  children?: (control: BotProfileControl) => ReactNode;
}) {
  const { t } = useTranslation();
  // Controlled fields, not `register`: the React Compiler keeps the ref
  // callbacks `register` hands out, so a reset would not reach the inputs.
  const { control, handleSubmit, reset } = useForm<BotProfileValues>({
    resolver: useZodResolver(botProfileSchema),
    values,
    resetOptions: KEEP_TYPED,
  });
  const resetTo = (to: BotProfileValues) => reset(to, DROP_TYPED);
  const submit = handleSubmit((form) => {
    const changes = changedFields(values, botProfileSchema.parse(form));
    // Only space around the name, or what somebody else already saved: nothing to send.
    if (Object.keys(changes).length === 0) resetTo(values);
    else onSubmit(changes, resetTo);
  });

  return (
    <SettingsForm noValidate onSubmit={submit}>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <div className="px-5 py-4">
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="bot-name">{t('bots.settings.profile.name')}</FieldLabel>
              <Input
                {...field}
                id="bot-name"
                autoComplete="off"
                aria-invalid={fieldState.invalid}
                disabled={pending}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          </div>
        )}
      />
      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <div className="border-t border-border-subtle px-5 py-4">
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="bot-description">
                {t('bots.settings.profile.description')}
              </FieldLabel>
              <Textarea
                {...field}
                id="bot-description"
                rows={2}
                placeholder={t('bots.settings.profile.descriptionPlaceholder')}
                aria-invalid={fieldState.invalid}
                disabled={pending}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          </div>
        )}
      />
      {children?.(control)}
      {error ? (
        <div className="border-t border-border-subtle px-5 py-3">
          <ErrorAlert message={error.message} correlationId={error.correlationId} />
        </div>
      ) : null}
      <SettingsFormSaveRow
        control={control}
        pending={pending}
        saved={saved}
        labels={{
          discard: t('bots.settings.profile.discard'),
          save: t('bots.settings.profile.save'),
          saving: t('bots.settings.profile.saving'),
          saved: t('bots.settings.profile.saved'),
        }}
        onDiscard={() => {
          resetTo(values);
          onDiscard();
        }}
      />
    </SettingsForm>
  );
}
