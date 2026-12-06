import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from '@oppenheimer/design-system-web';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { type ConsoleList, useConsoleList } from '@/lib/console';
import { PHONE_MENU, railItemShown } from '../lib/rail-order';

/**
 * The phone's menu: the rail's items its tab bar has no room for (Pull
 * requests, Automations, Artifacts), as rows at the head of the sidebar
 * drawer, with a hairline under them and a gap before the list's own body. The shell
 * shows it under 768px only. A press closes the drawer, as it opens the list.
 * An item waits for its flag as on the rail (`railItemShown`).
 */
export function ConsoleMenu() {
  const { t } = useTranslation();
  const list = useConsoleList();
  const { setOpenMobile } = useSidebar();
  const flags = { inboxOn: useFeatureFlag('inbox'), artifactsOn: useFeatureFlag('artifacts') };

  return (
    <>
      <SidebarGroup className="px-3 py-2" role="navigation" aria-label={t('nav.menu')}>
        <SidebarGroupContent>
          <SidebarMenu className="gap-px">
            {PHONE_MENU.map((entry) => {
              if (!railItemShown(entry.id, flags)) return null;
              const lists: readonly ConsoleList[] = entry.lists;
              return (
                <SidebarMenuItem key={entry.id}>
                  <SidebarMenuButton
                    isActive={lists.includes(list)}
                    render={<Link to={entry.to} onClick={() => setOpenMobile(false)} />}
                  >
                    <entry.Icon />
                    <span>{t(entry.labelKey)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      <SidebarSeparator className="mx-3 mb-2" />
    </>
  );
}
