import {
  ActivityPanelActions,
  ActivityPanelRow,
  ActivityPanelText,
  Button,
  Field,
  FieldError,
  Input,
  PillGroup,
  PillGroupItem,
} from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { useAddBotPermissionRule } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useZodResolver } from '@oppenheimer/frontend-web';
import {
  BOT_PERMISSION_RULE_MAX,
  BOT_PERMISSION_RULES_MAX,
  type CreateBotPermissionRuleDto,
  createBotPermissionRuleSchema,
} from '@oppenheimer/shared/schemas/bot';
import { type RefObject, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/** The form, as it opens: its one field takes the focus. */
const focusField = (form: HTMLFormElement | null) => form?.querySelector('input')?.focus();

/**
 * A new rule, written in the list itself: which way it goes, then its words.
 * What was typed stays when the row is folded, or when the API refused it.
 */
export function BotPanelNewRule({
  botId,
  held,
  buttonRef,
}: {
  botId: string;
  /** How many rules the bot has, of both kinds. */
  held: number;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { control, register, handleSubmit, reset, formState } = useForm<CreateBotPermissionRuleDto>(
    {
      resolver: useZodResolver(createBotPermissionRuleSchema),
      defaultValues: { effect: 'ask', text: '' },
    },
  );
  const add = useAddBotPermissionRule({
    onSuccess: () => {
      reset();
      close();
    },
  });
  const effect = useWatch({ control, name: 'effect' });
  const { text: refused } = formState.errors;

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  if (held >= BOT_PERMISSION_RULES_MAX) {
    return (
      <ActivityPanelText>
        {t('bots.chat.panel.rulesFull', { max: BOT_PERMISSION_RULES_MAX })}
      </ActivityPanelText>
    );
  }
  return (
    <div>
      <ActivityPanelRow
        icon={<Plus />}
        expanded={open}
        buttonRef={buttonRef}
        onClick={() => setOpen(!open)}
      >
        {t('bots.chat.panel.addRule')}
      </ActivityPanelRow>
      {open ? (
        <form
          ref={focusField}
          onSubmit={handleSubmit((rule) => add.mutate({ id: botId, ...rule }))}
          noValidate
          className="flex flex-col gap-2.5 px-1 pt-1 pb-2.5"
        >
          <Controller
            control={control}
            name="effect"
            render={({ field }) => (
              <PillGroup
                aria-label={t('bots.chat.panel.ruleKind')}
                value={field.value}
                onValueChange={field.onChange}
                disabled={add.isPending}
              >
                {(['ask', 'allow'] as const).map((kind) => (
                  <PillGroupItem key={kind} value={kind}>
                    {t(`bots.chat.panel.ruleKinds.${kind}`)}
                  </PillGroupItem>
                ))}
              </PillGroup>
            )}
          />
          <Field data-invalid={Boolean(refused)}>
            <Input
              {...register('text')}
              maxLength={BOT_PERMISSION_RULE_MAX}
              autoComplete="off"
              aria-invalid={Boolean(refused)}
              readOnly={add.isPending}
              placeholder={t(`bots.settings.permissions.rules.${effect}.placeholder`)}
              aria-label={t(`bots.settings.permissions.rules.${effect}.title`)}
            />
            <FieldError errors={[refused]} />
          </Field>
          <ErrorAlert
            error={add.error}
            fallback={t('bots.settings.permissions.saveFailed')}
            onDismiss={() => add.reset()}
          />
          <ActivityPanelActions>
            <Button type="submit" size="sm" pending={add.isPending} focusableWhenDisabled>
              {t('bots.settings.permissions.rules.add')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              {t('common.cancel')}
            </Button>
          </ActivityPanelActions>
        </form>
      ) : null}
    </div>
  );
}
