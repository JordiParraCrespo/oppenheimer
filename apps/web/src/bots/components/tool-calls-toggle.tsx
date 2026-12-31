import { IconButton, type IconButtonProps } from '@oppenheimer/design-system-web';
import { Wrench } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * The wrench at a bot chat's top that switches between its two views
 * (`useToolCallsShown`): the quiet chat, and the one that shows the bot's
 * work; lit while the work is shown. Props in, choice out. `variant` and `size`
 * are its place's: over the messages, or in the bar of tabs.
 */
export function ToolCallsToggle({
  shown,
  onShownChange,
  variant,
  size,
}: Pick<IconButtonProps, 'variant' | 'size'> & {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}) {
  const { t } = useTranslation();
  const label = shown ? t('bots.chat.hideToolCalls') : t('bots.chat.showToolCalls');
  return (
    <IconButton
      size={size}
      variant={variant}
      aria-label={label}
      title={label}
      aria-pressed={shown}
      data-dirty={shown ? '' : undefined}
      onClick={() => onShownChange(!shown)}
    >
      <Wrench />
    </IconButton>
  );
}
