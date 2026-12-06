import { DropdownMenuItem, DropdownMenuSeparator } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { CloseTabs } from '../lib/open-tabs';

/**
 * The closes a browser's tab menu offers: this tab, the others, those to its
 * left or right, all of them. A close with nothing to close (the first tab's
 * left, a lone tab's others) is offered disabled, so the menu keeps one shape.
 */
export function SessionTabCloseItems({
  index,
  count,
  onClose,
}: {
  /** The place, in the strip, of the tab the menu opened on. */
  index: number;
  /** How many tabs the strip draws. */
  count: number;
  onClose: (which: CloseTabs) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuItem onClick={() => onClose('this')}>
        {t('sessions.tabs.menu.close')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={count < 2} onClick={() => onClose('others')}>
        {t('sessions.tabs.menu.closeOthers')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={index === 0} onClick={() => onClose('left')}>
        {t('sessions.tabs.menu.closeLeft')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={index >= count - 1} onClick={() => onClose('right')}>
        {t('sessions.tabs.menu.closeRight')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => onClose('all')}>
        {t('sessions.tabs.menu.closeAll')}
      </DropdownMenuItem>
    </>
  );
}
