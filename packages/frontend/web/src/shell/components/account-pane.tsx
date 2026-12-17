import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Callout,
  DropdownMenuBack,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@oppenheimer/design-system-web';
import { LogOut, UserPlus } from '@oppenheimer/design-system-web/icons';
import { DEVICE_ACCOUNTS_MAX, type DeviceAccount } from '@oppenheimer/shared';
import { useTranslation } from 'react-i18next';

/** An account's face: its picture, or the initials of its name. */
export function AccountAvatar({ account }: { account: Pick<DeviceAccount, 'name' | 'image'> }) {
  const initials = account.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('');
  return (
    <Avatar size="sm" variant="accent">
      {account.image ? <AvatarImage src={account.image} alt="" /> : null}
      <AvatarFallback>{initials}</AvatarFallback>
    </Avatar>
  );
}

/**
 * Add another account, or why not: past the device's cap the row stays, off,
 * with the way to make room under it.
 */
export function AddAccountItem({
  count,
  onAdd,
}: {
  /** How many accounts are signed in on the device now. */
  count: number;
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  const full = count >= DEVICE_ACCOUNTS_MAX;
  return (
    <>
      <DropdownMenuItem disabled={full} onClick={onAdd}>
        <UserPlus />
        {t('nav.addAccount')}
      </DropdownMenuItem>
      {full ? (
        <p className="px-2 pb-1.5 text-xs text-fg-muted">
          {t('nav.addAccountLimit', { max: DEVICE_ACCOUNTS_MAX })}
        </p>
      ) : null}
    </>
  );
}

/**
 * The account menu's pane of the device's accounts: each one with its face,
 * its name and its workspace, the tab's own ticked; an account whose session
 * ended on this device is a row that signs it in again. Under them, Add
 * another account and Sign out of all accounts. Arrow keys move through the
 * rows and Enter switches, as in any menu.
 */
export function AccountPane({
  accounts,
  accountId,
  onBack,
  onPick,
  onSignInAgain,
  onAdd,
  onSignOutAll,
  signingOutAll,
  signOutAllError,
}: {
  accounts: readonly DeviceAccount[];
  /** The tab's account. */
  accountId: string | null;
  onBack: () => void;
  onPick: (account: DeviceAccount) => void;
  onSignInAgain: (account: DeviceAccount) => void;
  onAdd: () => void;
  onSignOutAll: () => void;
  signingOutAll: boolean;
  /** Already resolved to the words to show. */
  signOutAllError: string | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuBack onClick={onBack}>{t('nav.accountsTitle')}</DropdownMenuBack>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup
        value={accountId ?? ''}
        onValueChange={(userId) => {
          const account = accounts.find((row) => row.userId === userId);
          if (account && userId !== accountId) onPick(account);
        }}
      >
        {accounts.map((account) =>
          account.sessionExpired ? (
            <DropdownMenuItem key={account.userId} onClick={() => onSignInAgain(account)}>
              <AccountAvatar account={account} />
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="truncate">{account.name}</span>
                <span className="truncate text-xs text-warning">{t('nav.signInAgain')}</span>
              </span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuRadioItem
              key={account.userId}
              value={account.userId}
              icon={<AccountAvatar account={account} />}
              description={account.workspace?.name ?? account.email}
            >
              {account.name}
            </DropdownMenuRadioItem>
          ),
        )}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <AddAccountItem count={accounts.length} onAdd={onAdd} />
        <DropdownMenuItem
          variant="destructive"
          closeOnClick={false}
          disabled={signingOutAll}
          onClick={onSignOutAll}
        >
          <LogOut />
          {t('nav.signOutAll')}
        </DropdownMenuItem>
        {signOutAllError ? (
          <Callout tone="danger" className="mx-1 mt-1 mb-1">
            {signOutAllError}
          </Callout>
        ) : null}
      </DropdownMenuGroup>
    </>
  );
}
