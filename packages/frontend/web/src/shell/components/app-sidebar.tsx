import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@oppenheimer/design-system-web';
import { Link, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useAuthorizedNav } from '../hooks/use-authorized-nav';
import { useShell } from '../hooks/use-shell';
import { UserMenu } from './user-menu';

function workspaceInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '—';
}

/**
 * The workspace sidebar: brand row, the app's own body, and the user menu
 * pinned to the bottom. Width and hairline come from the design system's
 * `Sidebar`.
 *
 * Per the export, the head is one `--topbar-h` tall with 16px leading space
 * (`.op-sidebar__head`) and the foot 10px/12px (`.op-sidebar__foot`), which
 * keeps the brand row level with an app's content bar.
 *
 * The body is the nav list unless the app passes its own `sidebar` (the
 * console's session list, a feature because it reads a product hook); the
 * brand row and account menu stay here either way.
 *
 * On a phone the app's `menu` leads the body: the destinations the tab bar
 * has no room for. `menuOnly` is a screen that goes without a sidebar: on a
 * phone the sheet holds the menu alone, and from 768px there is none.
 */
export function AppSidebar({ menuOnly = false }: { menuOnly?: boolean }) {
  const { t } = useTranslation();
  const { workspace, sidebar, brand, rail, menu, menuAction, chrome = true } = useShell();
  const { isMobile } = useSidebar();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const entries = useAuthorizedNav();
  const workspaceName = workspace?.name ?? t('common.appName');

  if (menuOnly && !isMobile) return null;

  return (
    <Sidebar
      mobileTitle={t('nav.sidebarTitle')}
      mobileDescription={t('nav.sidebarDescription')}
      // The sidebar's panel is fixed to the viewport's left edge, and its gap
      // alone makes room for it in the flow; with a rail in front, the panel
      // starts past the rail's 56px too, or the rail covers its first column.
      className={rail ? 'data-[side=left]:left-14' : undefined}
    >
      <SidebarHeader className="h-14 flex-none flex-row items-center justify-between gap-2 py-0 pr-3 pl-4">
        {brand ?? (
          <div className="flex min-w-0 items-center gap-2.5">
            {workspace?.icon ?? (
              <Avatar size={24} className="rounded-md after:rounded-md">
                {workspace?.logo && (
                  <AvatarImage src={workspace.logo} alt="" className="rounded-md object-contain" />
                )}
                <AvatarFallback className="rounded-md bg-surface-sunken font-medium text-ink-600">
                  {workspaceInitial(workspaceName)}
                </AvatarFallback>
              </Avatar>
            )}
            <span className="truncate text-base font-medium text-ink-900">{workspaceName}</span>
          </div>
        )}
      </SidebarHeader>

      <SidebarContent className="gap-0">
        {menu ? <div className="md:hidden">{menu}</div> : null}
        {menuOnly
          ? null
          : (sidebar ?? (
              <SidebarGroup
                className="px-3 py-0"
                role="navigation"
                aria-label={t('nav.primaryNavigation')}
              >
                <SidebarGroupContent>
                  <SidebarMenu className="gap-px">
                    {entries.map((entry) => {
                      const Icon = entry.icon;
                      // A nested route lights its parent's row.
                      const active = pathname === entry.to || pathname.startsWith(`${entry.to}/`);

                      return (
                        <SidebarMenuItem key={entry.to}>
                          <SidebarMenuButton isActive={active} render={<Link to={entry.to} />}>
                            <Icon />
                            <span>{t(`nav.${entry.labelKey}`)}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
      </SidebarContent>

      {/* The hairline above the account row belongs to the full chrome, like
          the bar at the top: the console's list scrolls to the foot and the
          artboard draws no line there. */}
      <SidebarFooter className={chrome ? undefined : 'border-t-0'}>
        {/* On a phone the drawer's foot is the account's avatar and the app's
            primary action floating beside it; from 768px the account row. */}
        {isMobile && menuAction ? (
          <div className="flex items-center justify-between gap-3 px-1 pb-[env(safe-area-inset-bottom)]">
            <UserMenu trigger="avatar" />
            {menuAction}
          </div>
        ) : (
          <UserMenu />
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
