import { DropdownMenu, DropdownMenuTrigger, IconButton } from '@oppenheimer/design-system-web';
import { Ellipsis } from '@oppenheimer/design-system-web/icons';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionMenuContent, type SessionMenuPane } from '../../components/session-menu-content';

/**
 * A session row's ellipsis menu: the session's menu (`SessionMenuContent`)
 * under the row's ellipsis, with the sidebar's own Rename and Select. No key
 * hints: the export draws R, M and D, but nothing listens for them yet, and a
 * painted key that does nothing is a claim. Select starts picking rows to act
 * on together with this one, the way a touch screen with no ⌘-click gets
 * there.
 */
export function SessionRowMenu({
  open,
  onOpenChange,
  ...actions
}: Omit<
  ComponentProps<typeof SessionMenuContent>,
  'pane' | 'onPaneChange' | 'onMoved' | 'children' | 'align' | 'anchor' | 'side' | 'sideOffset'
> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [pane, setPane] = useState<SessionMenuPane>('root');

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setPane('root');
      }}
    >
      <DropdownMenuTrigger
        render={<IconButton aria-label={t('sessions.sidebar.actions')} size="xs" variant="quiet" />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <SessionMenuContent
        {...actions}
        align="end"
        pane={pane}
        onPaneChange={setPane}
        onMoved={() => onOpenChange(false)}
      />
    </DropdownMenu>
  );
}
