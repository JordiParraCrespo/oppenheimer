import { AccountScreen } from '../../features/profile/screens/account';
import { signOutOtherAccounts } from '../../lib/auth-client';

export default function AccountRoute() {
  return <AccountScreen signOutOthers={signOutOtherAccounts} />;
}
