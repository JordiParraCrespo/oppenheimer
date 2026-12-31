import { FieldSelect, Input, Textarea } from '@oppenheimer/design-system-web';
import type { BotFormField } from '@oppenheimer/shared/schemas/bot';
import type { ControllerRenderProps } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/** The side padding that starts what is typed under the field's label (`FormPanelField`). */
const UNDER_LABEL = 'px-2.25';

/** The control a form field's kind takes, written into the form as it is typed or picked. */
export function BotFormFieldInput({
  field,
  input,
  id,
  invalid,
  disabled,
  autoFocus,
}: {
  field: BotFormField;
  /** The field's hold on the form, from its `useController`. */
  input: ControllerRenderProps<Record<string, string>>;
  id: string;
  invalid: boolean;
  disabled: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  if (field.kind === 'select') {
    return (
      <FieldSelect
        aria-label={field.label}
        options={field.options.map((option) => ({ value: option, label: option }))}
        value={input.value || null}
        onValueChange={(value) => {
          input.onChange(value);
          input.onBlur();
        }}
        placeholder={field.placeholder ?? t('bots.chat.form.choose')}
        searchPlaceholder={t('bots.chat.form.choose')}
        emptyText={() => t('bots.chat.form.choose')}
        disabled={disabled}
        className={UNDER_LABEL}
      />
    );
  }
  const shared = {
    id,
    name: input.name,
    value: input.value ?? '',
    onBlur: input.onBlur,
    ref: input.ref,
    disabled,
    autoFocus,
    className: UNDER_LABEL,
    placeholder: field.placeholder ?? undefined,
    'aria-invalid': invalid,
    'aria-required': field.required,
  };
  if (field.kind === 'textarea') {
    return (
      <Textarea {...shared} rows={3} onChange={(event) => input.onChange(event.target.value)} />
    );
  }
  return (
    <Input
      {...shared}
      type={field.kind}
      inputMode={field.kind === 'number' ? 'decimal' : undefined}
      min={field.kind === 'number' ? (field.min ?? undefined) : undefined}
      max={field.kind === 'number' ? (field.max ?? undefined) : undefined}
      autoComplete={field.kind === 'email' ? 'email' : 'off'}
      onChange={(event) => input.onChange(event.target.value)}
    />
  );
}
