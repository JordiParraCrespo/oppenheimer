import { AccountScreen } from '../../features/profile/screens/account';
import { signOutAllAccounts } from '../../lib/auth-client';

export default function AccountRoute() {
  return <AccountScreen signOutAll={signOutAllAccounts} />;
}
