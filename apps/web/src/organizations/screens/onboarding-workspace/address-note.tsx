import { FieldDescription, type SlugStatus } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The line under the address field: that it is permanent once claimed, else
 * what the check says of it. A check that failed is not a verdict; it is said,
 * rather than leaving the field in a checking state nobody can clear.
 */
export function AddressNote({
  claimed,
  checkFailed,
  status,
  address,
}: {
  claimed: boolean;
  checkFailed: boolean;
  status: SlugStatus;
  /** The whole address, host included. */
  address: string;
}) {
  const { t } = useTranslation();

  if (claimed) {
    return (
      <FieldDescription>{t('onboarding.flow.workspace.permanent', { address })}</FieldDescription>
    );
  }
  if (checkFailed) {
    return (
      <FieldDescription tone="danger">
        {t('onboarding.flow.workspace.checkFailed')}
      </FieldDescription>
    );
  }
  switch (status) {
    case 'ok':
      return (
        <FieldDescription tone="success">
          {t('onboarding.flow.workspace.available', { address })}
        </FieldDescription>
      );
    case 'taken':
      return (
        <FieldDescription tone="danger">
          {t('onboarding.flow.workspace.taken', { address })}
        </FieldDescription>
      );
    case 'checking':
      return <FieldDescription>{t('onboarding.flow.workspace.checking')}</FieldDescription>;
    default:
      return <FieldDescription>{t('onboarding.flow.workspace.hint')}</FieldDescription>;
  }
}
