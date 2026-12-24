import { Field, FieldError, FieldLabel } from '@oppenheimer/design-system-web';
import type { BotFormField } from '@oppenheimer/shared/schemas/bot';
import { type Control, useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { BotFormFieldInput } from './bot-form-field-input';

/**
 * One field of a bot's form, bound to the form at the leaf, so typing in it
 * redraws this field and no other: its label (with a quiet "Optional" where
 * the bot did not need it), the control its kind takes, and its error under
 * it, said kindly and only once the person has left the field or tried to
 * send. A paragraph spans the card's width; the rest sit two to a row where
 * the card is wide enough.
 */
export function BotFormFieldControl({
  field,
  control,
  disabled,
  autoFocus,
}: {
  field: BotFormField;
  control: Control<Record<string, string>>;
  disabled: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const { field: input, fieldState } = useController({ name: field.id, control });
  const id = `bot-form-${field.id}`;
  const invalid = Boolean(fieldState.error);

  return (
    <Field data-invalid={invalid} className={field.kind === 'textarea' ? '@md:col-span-2' : ''}>
      <FieldLabel htmlFor={id} className="w-full justify-between">
        <span>{field.label}</span>
        {field.required ? null : (
          <span className="font-normal text-xs text-fg-subtle">{t('bots.chat.form.optional')}</span>
        )}
      </FieldLabel>
      <BotFormFieldInput
        field={field}
        input={input}
        id={id}
        invalid={invalid}
        disabled={disabled}
        autoFocus={autoFocus}
      />
      <FieldError errors={[fieldState.error]} />
    </Field>
  );
}
