import { Button, FieldGroup, PasswordInput } from '@oppenheimer/design-system-web';
import {
  AuthField,
  AuthFormFailure,
  type ResolvedErrorMessage,
  useZodResolver,
} from '@oppenheimer/frontend-web';
import { type NewPasswordValues, newPasswordSchema } from '@oppenheimer/shared/schemas/auth';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

export function ResetPasswordForm({
  isPending,
  error,
  onSubmit,
}: {
  isPending: boolean;
  error?: ResolvedErrorMessage;
  onSubmit: (values: NewPasswordValues) => void;
}) {
  const { t } = useTranslation();

  const {
    setError,
    getValues,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<NewPasswordValues>({
    resolver: useZodResolver(newPasswordSchema(t('auth.passwordsDoNotMatch'))),
    defaultValues: { password: '', confirmPassword: '' },
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <FieldGroup>
        <AuthFormFailure form={{ setError, getValues }} error={error} />

        <AuthField
          label={t('auth.resetPassword.newPassword')}
          htmlFor="password"
          error={errors.password}
        >
          <PasswordInput
            {...register('password')}
            id="password"
            size="lg"
            autoComplete="new-password"
            placeholder={t('auth.resetPassword.newPasswordPlaceholder')}
            aria-invalid={Boolean(errors.password)}
            disabled={isPending}
            showLabel={t('auth.showPassword')}
            hideLabel={t('auth.hidePassword')}
          />
        </AuthField>

        <AuthField
          label={t('auth.resetPassword.confirmPassword')}
          htmlFor="confirmPassword"
          error={errors.confirmPassword}
        >
          <PasswordInput
            {...register('confirmPassword')}
            id="confirmPassword"
            size="lg"
            autoComplete="new-password"
            placeholder={t('auth.resetPassword.confirmPasswordPlaceholder')}
            aria-invalid={Boolean(errors.confirmPassword)}
            disabled={isPending}
            showLabel={t('auth.showPassword')}
            hideLabel={t('auth.hidePassword')}
          />
        </AuthField>

        <Button
          type="submit"
          size="lg"
          block
          pending={isPending}
          pendingLabel={t('auth.resetPassword.submitting')}
        >
          {t('auth.resetPassword.submit')}
        </Button>
      </FieldGroup>
    </form>
  );
}
