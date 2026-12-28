import {
  Avatar,
  AvatarFallback,
  Callout,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuHeader,
  DropdownMenuItem,
  DropdownMenuPaneItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  DropdownMenuValue,
  IconButton,
  SidebarMenuButton,
} from '@oppenheimer/design-system-web';
import { ChevronDown, Globe, LogOut, Moon } from '@oppenheimer/design-system-web/icons';
import {
  useActiveAccount,
  useErrorMessage,
  useLogout,
  useLogoutAll,
  useProfile,
  useRefreshDeviceAccounts,
  useSwitchAccount,
} from '@oppenheimer/frontend-core/react';
import type { DeviceAccount } from '@oppenheimer/shared';
import { type Locale, locales } from '@oppenheimer/translations/locales';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '../../layout';
import { type ThemePreference, useTheme } from '../../theme';
import { type Leave, useLeaveGuard } from '../hooks/use-leave-guard';
import { useShell } from '../hooks/use-shell';
import { AccountAvatar, AccountPane, AddAccountItem } from './account-pane';

/** The appearances the menu offers, in the order the artboard lists them. */
const THEMES: readonly ThemePreference[] = ['light', 'dark', 'system'];

/**
 * The account row at the foot of the sidebar, and the menu it opens: a 32px
 * `.op-navitem` of 22px accent avatar, name and a 14px chevron (no role line:
 * the role under your own name is a fact you know) over a row-wide
 * `.op-accountmenu` of e-mail, appearance, language and "Log out". The middle
 * rows carry a 14px moon and globe, and "Log out" the 14px door in
 * the one tone the menu may colour.
 *
 * Appearance and language open sideways, so the menu stays a few rows tall
 * and the console needs no chrome bar for a theme toggle.
 *
 * Its first row is the tab's account. With one account on the device it is
 * the e-mail, and Add another account under it; with several, the row (face,
 * name, e-mail) slides the menu to the device's accounts, where picking one
 * switches this tab and no other. A switch that would lose text an editor has
 * not saved asks first. Log out signs out of the tab's account only.
 */
export function UserMenu({ trigger = 'sidebar' }: { trigger?: 'sidebar' | 'avatar' }) {
  const { t, i18n } = useTranslation();
  const { userMenuLinks = [] } = useShell();
  const { theme, setTheme } = useTheme();
  const { data: user } = useProfile();
  const navigate = useNavigate();
  // Log out leaves the device's other accounts signed in: the tab moves to
  // one of them (the app lands it on Sessions), or to sign-in when none is left.
  const logout = useLogout({ onSuccess: (next) => next || navigate({ to: '/login' }) });
  const resolveError = useErrorMessage();
  const { accountId, accounts } = useActiveAccount();
  const refreshAccounts = useRefreshDeviceAccounts();
  const switchAccount = useSwitchAccount();
  const logoutAll = useLogoutAll({ onSuccess: () => navigate({ to: '/login' }) });
  const [pane, setPane] = useState<'root' | 'accounts'>('root');
  const [open, setOpen] = useState(false);
  const guard = useLeaveGuard();
  const tabAccount = accounts.find((account) => account.userId === accountId);

  // Every way out of the page this menu offers (a switch, Add another
  // account, Sign in again) goes through here, so none of them throws away
  // text an editor has not saved without asking.
  const leave = (next: Leave) => {
    setOpen(false);
    setPane('root');
    guard.leave(next);
  };
  const pick = (account: DeviceAccount) =>
    leave({
      title: t('nav.switchAccountTitle', { name: account.name }),
      confirmLabel: t('nav.switchAccount'),
      run: () => switchAccount(account.userId),
    });
  const toSignIn = (email?: string) =>
    leave({
      title: t('nav.leavePageTitle'),
      confirmLabel: t('nav.leavePage'),
      run: () => navigate({ to: '/login', search: { add: true, email } }),
    });

  // Narrowed to `Locale` because the menu *names* it (`language.en`), not just
  // compares it: `t()` is typed over the catalog, and a bare `string` in the
  // key would not resolve to one. i18next only ever resolves to a locale the
  // app registered, which is this union.
  const currentLocale = (i18n.resolvedLanguage ?? i18n.language) as Locale;
  const name = user ? `${user.firstName} ${user.lastName}`.trim() : '';
  const initials = user ? `${user.firstName.charAt(0)}${user.lastName.charAt(0)}` : '';

  return (
    // A failed log out is shown inside the menu, which stays open for it; closing
    // the menu forgets it, so the next open starts clean.
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) refreshAccounts();
          else {
            logout.reset();
            logoutAll.reset();
            setPane('root');
          }
        }}
      >
        {trigger === 'avatar' ? (
          <DropdownMenuTrigger
            render={
              <IconButton
                variant="ghost"
                aria-label={`${t('nav.profile')}: ${name}`}
                className="cursor-pointer"
              />
            }
          >
            <Avatar size="md" variant="accent">
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger render={<SidebarMenuButton aria-label={name} />}>
            {/* The one tinted thing in the sidebar: `.op-avatar--accent`, which
              is what tells the row apart from the session list above it. */}
            <Avatar size="sm" variant="accent">
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate text-left">{name}</span>
            <ChevronDown className="size-3.5! text-sidebar-muted" />
          </DropdownMenuTrigger>
        )}

        <DropdownMenuContent
          side={trigger === 'avatar' ? 'bottom' : 'top'}
          align={trigger === 'avatar' ? 'end' : 'start'}
          sideOffset={6}
          className={trigger === 'avatar' ? 'w-56' : 'w-(--anchor-width)'}
        >
          {pane === 'accounts' ? (
            <AccountPane
              accounts={accounts}
              accountId={accountId}
              onBack={() => setPane('root')}
              onPick={pick}
              onSignInAgain={(account) => toSignIn(account.email)}
              onAdd={() => toSignIn()}
              onSignOutAll={() => logoutAll.mutate()}
              signingOutAll={logoutAll.isPending}
              signOutAllError={
                logoutAll.error
                  ? resolveError(logoutAll.error, t('nav.signOutAllFailed')).message
                  : null
              }
            />
          ) : (
            <>
              {/* The identity line, not a second avatar: which account this is, is
            the one thing the row below the menu cannot already show. As wide
            as the account row it opens from, so a long e-mail truncates
            rather than widening the menu. */}
              {accounts.length > 1 ? (
                <>
                  <DropdownMenuPaneItem onClick={() => setPane('accounts')}>
                    <AccountAvatar account={{ name, image: tabAccount?.image ?? null }} />
                    <span className="flex min-w-0 flex-1 flex-col gap-px">
                      <span className="truncate">{name}</span>
                      <span className="truncate text-xs text-fg-muted">{user?.email}</span>
                    </span>
                  </DropdownMenuPaneItem>
                  <DropdownMenuSeparator />
                </>
              ) : (
                <>
                  <DropdownMenuHeader>{user?.email}</DropdownMenuHeader>
                  <DropdownMenuGroup>
                    <AddAccountItem count={accounts.length} onAdd={() => toSignIn()} />
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                </>
              )}

              {userMenuLinks.length > 0 && (
                <>
                  <DropdownMenuGroup>
                    {userMenuLinks.map((link) => {
                      const Icon = link.icon;
                      return (
                        <DropdownMenuItem key={link.to} render={<Link to={link.to} />}>
                          <Icon />
                          {t(`nav.${link.labelKey}`)}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                </>
              )}

              <DropdownMenuGroup>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Moon />
                    {t('theme.label')}
                    <DropdownMenuValue>{t(`theme.${theme}`)}</DropdownMenuValue>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {/* One choice, so radio rather than a row of ticks: the menu is
                  saying which appearance is on, not which are. */}
                    <DropdownMenuRadioGroup
                      value={theme}
                      onValueChange={(next) => setTheme(next as ThemePreference)}
                    >
                      {THEMES.map((option) => (
                        <DropdownMenuRadioItem key={option} value={option}>
                          {t(`theme.${option}`)}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Globe />
                    {t('language.label')}
                    <DropdownMenuValue>{t(`language.${currentLocale}`)}</DropdownMenuValue>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={currentLocale}
                      onValueChange={(next) => i18n.changeLanguage(next as Locale)}
                    >
                      {locales.map((locale) => (
                        <DropdownMenuRadioItem key={locale} value={locale}>
                          {t(`language.${locale}`)}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuGroup>

              <DropdownMenuSeparator />

              <DropdownMenuGroup>
                <DropdownMenuItem
                  variant="destructive"
                  closeOnClick={false}
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  <LogOut />
                  {t('nav.logOut')}
                </DropdownMenuItem>
                {/* A `Callout`, not `ErrorAlert`: that card is drawn for a form or a
              page, and this menu is a column of rows. */}
                {logout.error ? (
                  <Callout tone="danger" className="mx-1 mt-1 mb-1">
                    {resolveError(logout.error, t('nav.logOutFailed')).message}
                  </Callout>
                ) : null}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {guard.leaving ? (
        <ConfirmDialog
          title={guard.leaving.title}
          description={t('nav.switchAccountDescription')}
          confirmLabel={guard.leaving.confirmLabel}
          pending={false}
          onClose={guard.cancel}
          onConfirm={guard.confirm}
        />
      ) : null}
    </>
  );
}
