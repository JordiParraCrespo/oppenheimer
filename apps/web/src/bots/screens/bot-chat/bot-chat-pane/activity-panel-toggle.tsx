import { IconButton } from '@oppenheimer/design-system-web';
import { PanelRight } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * The button in a bot chat's bar, beside the wrench, that shows or hides the
 * activity panel (`useActivityPanelShown`); lit while it shows. Props in,
 * choice out.
 */
export function ActivityPanelToggle({
  shown,
  onShownChange,
}: {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}) {
  const { t } = useTranslation();
  const label = shown ? t('bots.chat.panel.hide') : t('bots.chat.panel.show');
  return (
    <IconButton
      size="sm"
      variant="quiet"
      aria-label={label}
      title={label}
      aria-pressed={shown}
      data-dirty={shown ? '' : undefined}
      onClick={() => onShownChange(!shown)}
    >
      <PanelRight />
    </IconButton>
  );
}
